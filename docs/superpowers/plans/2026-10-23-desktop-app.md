# Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A macOS menu-bar app that reads text from anywhere: select text in any app and press ⌥Space, or drag a box over the screen (⌥⇧Space), and a small panel next to the text reads it aloud with the moving word highlighted.

**Architecture:**
- **Core** stays as it is in shape: its public API is tidied, and two reading fixes land (bullets aren't spoken; built-in property names like "constructor" read as words).
- **`@voisynk/browser`** (new workspace): the web-view adapters move out of the experiment, so the app and the experiment share them. The HTTP engine client accepts the engine's absolute address.
- **The speech engine** answers the app's window directly (`--allow-origin`, a `Host` check), exits with the app (`--exit-with`), stays near 2 GB (it empties the Apple GPU's cache after each request) and stays warm (`--keep-warm`), and keeps a log people can follow.
- **`voisynk-mac`** (new Swift package): a command-line helper the app runs for the selected text, the text in a screen rect (on-device OCR), and permissions. It prints one JSON object.
- **The app** (`apps/desktop`, Tauri v2): Rust for the menu bar, windows, shortcuts, settings, and the engine and helper processes; React for the windows (a panel, a reader window, a screen picker, settings), all built on one shared reading view.

**Tech Stack:**
- TypeScript 7 (strict), React 19, Vite 8, Vitest 5, npm workspaces.
- Tauri 2.12 (Rust 1.99) with the global-shortcut, autostart, store, clipboard-manager and dialog plugins; `objc2-app-kit` for macOS window levels.
- Swift 6.3 (Xcode), ScreenCaptureKit and Vision; macOS 15.2 or later.
- The Kokoro engine in `adapters/speech/kokoro` (Python, `uv`).

**Spec:** `docs/superpowers/specs/2026-10-18-desktop-app-design.md`

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block was run in a prototype that the user tried for several days:**
- Each task's commit was checked on its own: every suite that exists at that point passes, and the typecheck exits 0.
- Each "Expected: FAIL" below is the real output of the new tests run before the code they test.
- Edits are exact "Replace … with …" pairs. Each `Replace` text appears exactly once in its file at the moment you apply it; apply a file's edits in the order given.

**npm safety:** install with `--offline`. Never interrupt a running `npm install` or `npm ci`, because npm rolls back by deleting `node_modules`.

## What changed while executing (2026-10-23/24)

The tasks below ran as written; each was then reviewed for spec compliance and code quality, and the reviews' fixes went in as their own commits on `feature/desktop-app`. So the code blocks here are the starting point, and the branch holds the reviewed versions. The spec is updated to match.

| Task | As planned | Review fixes | Tests at the end of the task |
| --- | --- | --- | --- |
| 1 Core API | 1551670 | a27d1cb: the facade's unused query functions deleted with their 9 tests; `SpeechDocumentOptions` documented | Core 328 |
| 2 Bullets, built-in names | 61981e9 | 00ad86c, f177335: the code-language table through `lookup()`; real line starts; bullets only in prose; NBSP; a bullet before a line break | Core 339 |
| 3 `@voisynk/browser` | 89964aa | df46f6e: a trailing slash on the base; tests of what it sends | browser 11 |
| 4 Engine browser access | 8952c97 | 0365476: the Vite proxy drops `Origin`; malformed requests get 400; `--allow-origin` values checked | engine 40 |
| 5 Engine life and log | c32aeaf | 6d3d7ee: a second SIGTERM ignored; GPU housekeeping can't fail a reading; a failing keep-warm logs one line; steadier tests | engine 57 |
| 6 Swift helper | 457586d | 48c9183: the pasteboard snapshot tested; up to 1.5 s for a slow copy; Swift 6 mode; sturdier edges | Swift 16 |
| 7 Rust backbone | 89f0d56 | b53ba87, e41c722: no emit under the engine lock; a lifecycle lock; the engine's own process group; one pick at a time; the pointer on mixed-scale displays; file and log limits | Rust 27 |
| 8 Reading view, panel, reader | 7d51222 | bcfefcb, 1a9b70d: subscribe once; survive an engine restart; one reading at a time on play; the app's own "isn't answering" message (browser 12); labels | desktop 18 |
| 9 Picker, settings | 3f1fc4a | a7ec017, 0fa5b4d: pointer capture; the recorder refuses shortcuts that take keys from every app, and keys the shortcut library can't use; labels | desktop 31 |
| 10 Docs | e1118f1 | 38884c6: the spec, FINDINGS §7h and this section | |
| Final review | | 18e6fb2: ready after a failed warm-up; the log lines the app reads pinned by tests; "from an app"; launch at login checked with a built app | engine 58, Rust 28, desktop 32 |

**So the counts in the steps below are the plan's, not the branch's:** at the end, Core 339, browser 12, desktop 32, engine 58, Swift 16, Rust 28. Task 9 Step 8 (running the app) moved to Task 11, because the user was running another copy of the app.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `core/src/index.ts`, `speech/document.ts`, `text/sentences.ts` (+ tests) | 1 | the public API without the whole-text timeline facade; `SpeechDocumentOptions` |
| `core/src/text/speakable/scan.ts`, `lexicon.ts`, `detectors.ts` (+ `build.test.ts`) | 2 | bullets silenced or made a pause; `lookup()` over a table's own entries |
| `interfaces/browser/` | 3 | `@voisynk/browser`: `htmlAudio.ts`, `httpEngine.ts` (absolute base), `voices.ts` |
| `experiments/day3-timing/web/` | 3, 4 | imports `@voisynk/browser`; its proxy sends the engine's own host |
| `adapters/speech/kokoro/server.py` (+ `test_server.py`) | 4, 5 | CORS and the Host check; `--exit-with`; `--keep-warm`; the log format |
| `adapters/speech/kokoro/kokoro_engine.py` | 5 | the GPU cache emptied after each synthesis; `keep_warm`; audio without timings |
| `adapters/macos/` | 6 | `voisynk-mac`: `selection`, `capture-text`, `permissions`; `VoisynkMacCore` (tested) |
| `apps/desktop/src-tauri/` | 7 | the Rust backbone: `placement.rs`, `settings.rs`, `helper.rs`, `engine.rs`, `lib.rs` |
| `apps/desktop/src/reading/`, `panel/`, `reader/`, `tauri.ts`, `app.css` | 8 | the shared reading view, the panel and the reader window |
| `apps/desktop/src/picker/`, `settings/` | 9 | the screen picker and the settings window |
| `README.md`, `TECHNICAL_DECISION.md` | 10 | how to run the app; §22 |

---

### Task 0: Worktree and tools

No commit.

- [ ] **Step 1: Create the worktree and install**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/desktop-app -b feature/desktop-app main
cd .worktrees/desktop-app
npm ci --offline
npm test
npm run typecheck
(cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -3)
```

Expected: `Tests  337 passed (337)` for Core and `Tests  2 passed (2)` for the experiment; the typecheck exits 0; the engine prints `Ran 32 tests` and `OK`. All later paths are relative to the worktree root.

- [ ] **Step 2: Check the toolchains**

```bash
export PATH="$HOME/.cargo/bin:$PATH"
rustc --version && cargo --version
swift --version
uv --version
sw_vers -productVersion
```

Expected: Rust 1.99 or later, Swift 6.3 or later, any `uv`, and macOS 15.2 or later. Rust lives in `~/.cargo/bin`; keep that `export` in every shell that runs `cargo` or `npx tauri`. The first `cargo` build in Task 7 and the first `npm install` of the Tauri packages in Task 8 need the internet.

---

### Task 1: Tidy Core's public API

The whole-text timeline facade (`buildTimeline`, `wordAt`, the top-level sentence skips) predates reading in pieces; nothing outside Core's tests uses it. This is a refactor: no behaviour changes, and the test count stays at 337.

**Files:**
- Modify: `core/src/index.ts`, `core/src/speech/document.ts`, `core/src/text/sentences.ts`
- Test: `core/src/text/sentences.test.ts`, `core/src/timing/timeline.test.ts`

- [ ] **Step 1: Stop exporting the facade, and export the document options under their new name**

In `core/src/index.ts`:

Edit 1 of 3. Replace:

```ts
// Timing: follow timed speech through the speakable and source texts.
```

with:

```ts
// Timing: timed words, and where they sit in the speakable and source texts.
```

Edit 2 of 3. Replace:

```ts
export type { SpeechTiming, Timeline, TimelineWord } from "./timing/types";
export {
  buildTimeline,
  nextSentence,
  previousSentence,
  RESTART_THRESHOLD,
  wordAt,
  wordAtSpokenOffset,
} from "./timing/timeline";
```

with:

```ts
export type { SpeechTiming, TimelineWord } from "./timing/types";
```

Edit 3 of 3. Replace:

```ts
export type { DocumentOptions } from "./speech/document";
```

with:

```ts
export type { SpeechDocumentOptions } from "./speech/document";
```

- [ ] **Step 2: Rename `DocumentOptions`**

In `core/src/speech/document.ts`:

Edit 1 of 2. Replace:

```ts
export interface DocumentOptions {
```

with:

```ts
export interface SpeechDocumentOptions {
```

Edit 2 of 2. Replace:

```ts
export function createSpeechDocument(engine: SpeechEngine, source: string, options: DocumentOptions): SpeechDocument {
```

with:

```ts
export function createSpeechDocument(engine: SpeechEngine, source: string, options: SpeechDocumentOptions): SpeechDocument {
```

- [ ] **Step 3: Delete the dead `sentenceStarts`**

In `core/src/text/sentences.ts`:

Replace:

```ts
 * Index of the first timed word of each sentence, ascending.
 * `words` are positioned in the speakable text (as `mapWords` returns them); unmapped words are
 * never chosen as a sentence's first word.
 */
export function sentenceStarts(speakable: string, words: readonly MappedWord[]): number[] {
  return sentenceStartsAt(sentenceBoundaries(speakable), words);
}

/**
 * Like `sentenceStarts`, with the boundaries already found (by `sentenceBoundaries`). Only the
 * boundaries matter that fall among the words, so a piece of a longer text can pass just its own.
 * The first word always starts a sentence.
```

with:

```ts
 * Index of the first timed word of each sentence, ascending, given the text's sentence boundaries (from
 * `sentenceBoundaries`). `words` are positioned in the speakable text (as `mapWords` returns them);
 * unmapped words are never chosen as a sentence's first word. Only the boundaries matter that fall among
 * the words, so a piece of a longer text can pass just its own. The first word always starts a sentence.
```

- [ ] **Step 4: Point its tests at `sentenceStartsAt`**

In `core/src/text/sentences.test.ts`:

Edit 1 of 3. Replace:

```ts
import { describe, expect, it } from "vitest";
import { sentenceStarts } from "./sentences";
import { toSpeakable } from "./speakable/build";
```

with:

```ts
import { describe, expect, it } from "vitest";
import { sentenceBoundaries, sentenceStartsAt } from "./sentences";
import { toSpeakable } from "./speakable/build";
```

Edit 2 of 3. Replace:

```ts

/** The first word of each sentence, for readable assertions. */
```

with:

```ts

/** Where sentences start in `text`, for these words. */
const sentenceStarts = (text: string, words: readonly MappedWord[]) => sentenceStartsAt(sentenceBoundaries(text), words);

/** The first word of each sentence, for readable assertions. */
```

Edit 3 of 3. Replace:

```ts

describe("sentenceStarts", () => {
  it("splits sentences on one line", () => {
```

with:

```ts

describe("sentenceStartsAt", () => {
  it("splits sentences on one line", () => {
```

In `core/src/timing/timeline.test.ts`, which imports the facade from its own module now:

Edit 1 of 2. Replace:

```ts
import { sentenceStarts } from "../text/sentences";
```

with:

```ts
import { sentenceBoundaries, sentenceStartsAt } from "../text/sentences";
```

Edit 2 of 2. Replace:

```ts
    expect(timeline.sentenceStarts).toEqual(sentenceStarts(st.speakable, spoken));
```

with:

```ts
    expect(timeline.sentenceStarts).toEqual(sentenceStartsAt(sentenceBoundaries(st.speakable), spoken));
```

- [ ] **Step 5: Run the tests and the typecheck**

```bash
npm test -w core
npm run typecheck
```

Expected: `Tests  337 passed (337)`; the typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add core
git commit -m "core: tidy the public API for the desktop app"
```

---

### Task 2: Core reads bullets and built-in names correctly

Two bugs found by using the prototype:
- **Bullets broke highlighting.** Kokoro drops word timings for a piece when it's asked to say "•", "◦" or "*". A bullet or dash at a line start, followed by a blank, becomes silent; a round or arrow bullet between blanks inside a line (as copied web text often has) becomes a pause (".").
- **"constructor" was read as "function Object() { [native code] }".** Core's lookup tables are plain objects, which inherit JavaScript's built-in properties. Every lookup now goes through `lookup(table, key)`, which counts only the table's own entries.

**Files:**
- Modify: `core/src/text/speakable/scan.ts`, `core/src/text/speakable/lexicon.ts`, `core/src/text/speakable/detectors.ts`
- Test: `core/src/text/speakable/build.test.ts`

- [ ] **Step 1: Write the failing tests**

In `core/src/text/speakable/build.test.ts`:

Edit 1 of 2. Replace:

```ts
      "e.g.", "a.m.", "U.S.", "Dr. Smith", "in 2026.", "3.14", "1.5", "95%", "well-known",
      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "the ID card", "press Shift",
      "Washington, D.C.", "a Ph.D. in", "McDonald's", "he/she/they", "Items:\n* first\n* second",
      "Quote:\n> hello", "wait...then", "a PhD", "NaN", "Great! Thanks!", "Hi!there", "Wow!!",
    ]) {
```

with:

```ts
      "e.g.", "a.m.", "U.S.", "Dr. Smith", "in 2026.", "3.14", "1.5", "95%", "well-known",
      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "the ID card", "press Shift",
      "Washington, D.C.", "a Ph.D. in", "McDonald's", "he/she/they",
      "Quote:\n> hello", "wait...then", "a PhD", "NaN", "Great! Thanks!", "Hi!there", "Wow!!",
    ]) {
```

Edit 2 of 2. Replace:

```ts
      expect(findViolation(toSpeakable(input(name)))).toBeNull();
    }
  });
});
```

with:

```ts
      expect(findViolation(toSpeakable(input(name)))).toBeNull();
    }
  });
});

describe("toSpeakable: words that are also built-in object names", () => {
  it("never speaks JavaScript's own Object properties (\"the constructor\" once read \"function Object()…\")", () => {
    for (const name of Object.getOwnPropertyNames(Object.prototype)) {
      const spoken = toSpeakable(`the ${name} here`).speakable;
      expect(spoken, name).not.toMatch(/function|native code|\[object/);
    }
    expect(toSpeakable("Replace the constructor here.").speakable).toBe("Replace the constructor here.");
  });
});

describe("toSpeakable: bullets in plain text", () => {
  const spoken = (source: string) => toSpeakable(source).speakable;

  it("doesn't speak a list marker at the start of a line", () => {
    expect(spoken("• feat: add units\n• fix: the grid")).toBe(" feat: add units\n fix: the grid");
    expect(spoken("  ◦ nested\n- dash\n* star\n– en dash")).toBe("   nested\n dash\n star\n en dash");
  });

  it("turns a bullet in the middle of a line into a full stop, so each item is a sentence", () => {
    expect(spoken("Add units • Merge branch • Refactor")).toBe("Add units . Merge branch . Refactor");
  });

  it("leaves a dash inside a line alone, and markers not followed by a space", () => {
    expect(spoken("Voisynk - a reading tool")).toBe("Voisynk - a reading tool");
    expect(spoken("•bold and *emphasis*")).toBe("•bold and *emphasis*");
  });

  it("drops a Markdown-style star list in plain text too (a spoken * loses a word's timing)", () => {
    expect(spoken("Items:\n* first\n* second")).toBe("Items:\n first\n second");
  });

  it("maps the text after a marker back to the source", () => {
    const st = toSpeakable("• feat");
    expect(findViolation(st)).toBeNull();
    const at = st.speakable.indexOf("feat");
    const segment = st.segments.find((s) => s.spokenStart <= at && at < s.spokenEnd);
    expect(segment && segment.sourceStart + (at - segment.spokenStart)).toBe(2);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
npm test -w core -- src/text/speakable/build.test.ts
```

Expected: FAIL, `Tests  4 failed | 14 passed (18)`:
- `never speaks JavaScript's own Object properties` with `AssertionError: constructor: expected 'the function Object() { [native code]…' not to match /function|native code|\[object/`
- `doesn't speak a list marker at the start of a line` with `expected '• feat: add units\n• fix: the grid' to be ' feat: add units\n fix: the grid'`
- `turns a bullet in the middle of a line into a full stop, so each item is a sentence` with `expected 'Add units • Merge branch • Refactor' to be 'Add units . Merge branch . Refactor'`
- `drops a Markdown-style star list in plain text too` with `expected 'Items:\n* first\n* second' to be 'Items:\n first\n second'`

- [ ] **Step 3: Silence the bullets**

In `core/src/text/speakable/scan.ts`:

Edit 1 of 2. Replace:

```ts
const WORD_CHAR = /[A-Za-z0-9_]/;

```

with:

```ts
const WORD_CHAR = /[A-Za-z0-9_]/;
/** A list marker at the start of a line (before a space): not spoken; the line start already ends a sentence. */
const LINE_MARKER = /[•◦▪‣●○■□▸►–*-]/;
/** A bullet in the middle of a line, between spaces (list items joined onto one line): spoken as a full stop. */
const INLINE_BULLET = /[•◦‣●○▸►]/;
const BLANK = /[ \t]/;

/** Whether only spaces or tabs come between the start of the line (or `from`) and `i`. */
function atLineStart(source: string, from: number, i: number): boolean {
  let j = i - 1;
  while (j >= from && BLANK.test(source[j])) j--;
  return j < from || source[j] === "\n";
}

```

Edit 2 of 2. Replace:

```ts
  while (i < to) {
    const found = isWordStart(text, i) ? detect(text, i) : null;
```

with:

```ts
  while (i < to) {
    // Bullets: Kokoro loses word timings after a spoken "•", and they aren't words anyway.
    if (BLANK.test(text[i + 1] ?? "") && (LINE_MARKER.test(text[i]) || INLINE_BULLET.test(text[i]))) {
      const lineStart = atLineStart(text, from, i);
      if (lineStart && LINE_MARKER.test(text[i])) {
        builder.addVerbatim(verbatimStart, i);
        verbatimStart = ++i;
        continue;
      }
      if (!lineStart && INLINE_BULLET.test(text[i]) && BLANK.test(text[i - 1])) {
        builder.addVerbatim(verbatimStart, i);
        builder.addPiece(".", i, i + 1);
        verbatimStart = ++i;
        continue;
      }
    }
    const found = isWordStart(text, i) ? detect(text, i) : null;
```

- [ ] **Step 4: Look up only a table's own entries**

In `core/src/text/speakable/lexicon.ts`:

Edit 1 of 4. Replace:

```ts
import type { Piece } from "./types";

```

with:

```ts
import type { Piece } from "./types";

/**
 * `table[key]`, counting only the table's own entries: a plain object also inherits "constructor", "toString"
 * and the like, which must never be spoken ("the constructor" once came out as "function Object() { … }").
 */
export function lookup(table: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

```

Edit 2 of 4. Replace:

```ts
export function speakPart(part: string): string {
  const known = PRONUNCIATIONS[part.toLowerCase()];
  if (known) return known;
```

with:

```ts
export function speakPart(part: string): string {
  const known = lookup(PRONUNCIATIONS, part.toLowerCase());
  if (known) return known;
```

Edit 3 of 4. Replace:

```ts
  const lower = part.toLowerCase();
  const known = PRONUNCIATIONS[lower];
  if (known) return known;
```

with:

```ts
  const lower = part.toLowerCase();
  const known = lookup(PRONUNCIATIONS, lower);
  if (known) return known;
```

Edit 4 of 4. Replace:

```ts
      pieces.push(...splitName(token, at));
    } else if (SYMBOL_NAMES[token]) {
      pieces.push({ sourceStart: at, sourceEnd: at + 1, spoken: SYMBOL_NAMES[token] });
    }
```

with:

```ts
      pieces.push(...splitName(token, at));
    } else {
      const symbol = lookup(SYMBOL_NAMES, token);
      if (symbol) pieces.push({ sourceStart: at, sourceEnd: at + 1, spoken: symbol });
    }
```

In `core/src/text/speakable/detectors.ts`:

Edit 1 of 3. Replace:

```ts
  splitName,
} from "./lexicon";
```

with:

```ts
  splitName,
  lookup,
} from "./lexicon";
```

Edit 2 of 3. Replace:

```ts
  split(match, start) {
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken: OPERATOR_NAMES[match] }];
  },
```

with:

```ts
  split(match, start) {
    const spoken = lookup(OPERATOR_NAMES, match);
    return spoken ? [{ sourceStart: start, sourceEnd: start + match.length, spoken }] : [];
  },
```

Edit 3 of 3. Replace:

```ts
    const lower = match.toLowerCase();
    if (!PRONUNCIATIONS[lower] || PROSE_WORDS.has(lower)) return [];
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken: PRONUNCIATIONS[lower] }];
  },
```

with:

```ts
    const lower = match.toLowerCase();
    const spoken = lookup(PRONUNCIATIONS, lower);
    if (!spoken || PROSE_WORDS.has(lower)) return [];
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken }];
  },
```

- [ ] **Step 5: Run the tests**

```bash
npm test -w core
npm run typecheck
```

Expected: `Tests  343 passed (343)`; the typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add core
git commit -m "core: silence bullets, and never read built-in property names as code"
```

---

### Task 3: The `@voisynk/browser` workspace

The experiment's web-view adapters (`htmlAudio.ts`, `httpEngine.ts`, `voices.ts`) move into a workspace the desktop app can share. The app calls the engine at its absolute address (`http://127.0.0.1:<port>/api`), so the engine client must make the engine's root-relative audio URLs (`/api/audio/….wav`) absolute against it.

**Files:**
- Create: `interfaces/browser/package.json`, `interfaces/browser/tsconfig.json`, `interfaces/browser/src/index.ts`
- Move: `experiments/day3-timing/web/src/{htmlAudio,httpEngine,voices,voices.test}.ts` → `interfaces/browser/src/`
- Modify: `package.json`, `experiments/day3-timing/web/package.json`, `experiments/day3-timing/web/src/main.ts`, `interfaces/browser/src/htmlAudio.ts`, `interfaces/browser/src/httpEngine.ts`
- Test: `interfaces/browser/src/httpEngine.test.ts`

- [ ] **Step 1: Move the adapters**

```bash
mkdir -p interfaces/browser/src
for f in htmlAudio.ts httpEngine.ts voices.ts voices.test.ts; do
  git mv "experiments/day3-timing/web/src/$f" "interfaces/browser/src/$f"
done
```

In `interfaces/browser/src/htmlAudio.ts`, drop the note that it would move:

Delete:

```ts
 * Moves to interfaces/browser/ with the desktop app.
```

- [ ] **Step 2: Make it a workspace**

Create `interfaces/browser/package.json`:

```json
{
  "name": "@voisynk/browser",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@voisynk/core": "*"
  },
  "devDependencies": {
    "typescript": "^7.0.2",
    "vitest": "^5.0.3"
  }
}
```

Create `interfaces/browser/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": [],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src"]
}
```

Create `interfaces/browser/src/index.ts`:

```ts
// Browser adapters for @voisynk/core: audio through an <audio> element, and the local speech engine over HTTP.
// Used by every interface that runs in a web view: the Day 3 experiment page and the desktop app.
export { createHtmlAudio } from "./htmlAudio";
export { createHttpEngine } from "./httpEngine";
export { voiceLabel } from "./voices";
```

In the root `package.json`:

Replace:

```json
    "core",
    "experiments/day3-timing/web"
```

with:

```json
    "core",
    "interfaces/browser",
    "experiments/day3-timing/web"
```

- [ ] **Step 3: The experiment imports it**

In `experiments/day3-timing/web/package.json` (its own tests moved out, so it passes with none):

Edit 1 of 2. Replace:

```json
    "test": "vitest run",
```

with:

```json
    "test": "vitest run --passWithNoTests",
```

Edit 2 of 2. Replace:

```json
    "@voisynk/core": "*"
```

with:

```json
    "@voisynk/core": "*",
    "@voisynk/browser": "*"
```

In `experiments/day3-timing/web/src/main.ts`:

Replace:

```ts
import { createHtmlAudio } from "./htmlAudio";
import { createHttpEngine } from "./httpEngine";
import { voiceLabel } from "./voices";
```

with:

```ts
import { createHtmlAudio, createHttpEngine, voiceLabel } from "@voisynk/browser";
```

Then link the workspace:

```bash
npm install --offline --no-audit --no-fund
```

Expected: it finishes without errors and `package-lock.json` gains `interfaces/browser`.

- [ ] **Step 4: Write the failing tests for the engine client**

Create `interfaces/browser/src/httpEngine.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpEngine } from "./httpEngine";

/** Answer every fetch with `body` (as JSON) and `status`, recording the URLs asked for. */
function answer(body: unknown, status = 200): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  return asked;
}

const SPEECH = { text: "Hi.", voice: "af_heart", sampleRate: 24000, audio: "/api/audio/abc.wav", words: [] };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createHttpEngine", () => {
  it("keeps root-relative audio URLs on the page's own origin", async () => {
    const asked = answer(SPEECH);
    const speech = await createHttpEngine("/api").synthesize({ text: "Hi.", voice: "af_heart" });
    expect(asked).toEqual(["/api/speech"]);
    expect(speech.audio).toBe("/api/audio/abc.wav");
  });

  it("calls an absolute base and makes the audio URL absolute against it", async () => {
    const asked = answer(SPEECH);
    const speech = await createHttpEngine("http://127.0.0.1:9000/api").synthesize({ text: "Hi.", voice: "af_heart" });
    expect(asked).toEqual(["http://127.0.0.1:9000/api/speech"]);
    expect(speech.audio).toBe("http://127.0.0.1:9000/api/audio/abc.wav");
  });

  it("lists voices", async () => {
    answer(["af_heart", "bf_emma"]);
    await expect(createHttpEngine("/api").voices()).resolves.toEqual(["af_heart", "bf_emma"]);
  });

  it("passes the engine's error message on", async () => {
    answer({ error: "Unknown voice 'zz'." }, 400);
    await expect(createHttpEngine("/api").synthesize({ text: "Hi.", voice: "zz" })).rejects.toThrow("Unknown voice 'zz'.");
  });

  it("says the engine isn't reachable when the request fails", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(createHttpEngine("http://127.0.0.1:9000/api").voices()).rejects.toThrow(
      "Speech engine not reachable at http://127.0.0.1:9000/api",
    );
  });

  it("rejects an answer of the wrong shape", async () => {
    answer({ ...SPEECH, text: "Something else." });
    await expect(createHttpEngine("/api").synthesize({ text: "Hi.", voice: "af_heart" })).rejects.toThrow(
      "gave an unexpected answer to /speech",
    );
  });
});
```

- [ ] **Step 5: Run them to see one fail**

```bash
npm test -w interfaces/browser
```

Expected: FAIL, `Tests  1 failed | 7 passed (8)`: `calls an absolute base and makes the audio URL absolute against it`, with `AssertionError: expected '/api/audio/abc.wav' to be 'http://127.0.0.1:9000/api/audio/abc.w…'`.

- [ ] **Step 6: Accept an absolute base**

In `interfaces/browser/src/httpEngine.ts`:

Edit 1 of 2. Replace:

```ts
 * A SpeechEngine backed by the local speech server (adapters/speech/kokoro/server.py) at `base`.
 * `base` must be exactly "/api" on the page's own origin: the server answers with root-relative /api/audio/... URLs.
 * Moves to interfaces/ with the desktop app.
```

with:

```ts
 * A SpeechEngine backed by the local speech server (adapters/speech/kokoro/server.py) at `base`: either "/api" on
 * the page's own origin (e.g. through a dev proxy), or the engine's absolute address, like
 * "http://127.0.0.1:8787/api" (the engine must allow the page's origin; see its --allow-origin). The server answers
 * with root-relative /api/audio/... URLs, which are made absolute against an absolute `base`.
```

Edit 2 of 2. Replace:

```ts
      return { timing: { text: body.text, words: body.words as Speech["timing"]["words"] }, audio: body.audio };
```

with:

```ts
      const audio = /^https?:\/\//.test(base) ? new URL(body.audio, base).href : body.audio;
      return { timing: { text: body.text, words: body.words as Speech["timing"]["words"] }, audio };
```

- [ ] **Step 7: Run everything**

```bash
npm test
npm run typecheck
```

Expected: Core `Tests  343 passed (343)`, browser `Tests  8 passed (8)`, and the experiment `No test files found, exiting with code 0`; the typecheck exits 0.

- [ ] **Step 8: Commit**

```bash
git add -A package.json package-lock.json interfaces experiments/day3-timing/web
git commit -m "browser: the @voisynk/browser workspace, shared by the experiment and the desktop app"
```

---

### Task 4: The engine answers the app's window, and only its own host name

The app's windows load from `http://localhost:1420` (the Vite dev server) or `tauri://localhost`, not from the engine's origin, so the browser needs CORS headers. The engine gives them only to origins named with `--allow-origin`, and refuses others. It also refuses any request whose `Host` isn't `127.0.0.1:<port>` or `localhost:<port>`, which blocks DNS rebinding (TECHNICAL_DECISION §20).

**Files:**
- Modify: `adapters/speech/kokoro/server.py`, `experiments/day3-timing/web/vite.config.ts`
- Test: `adapters/speech/kokoro/test_server.py`

- [ ] **Step 1: Write the failing tests**

In `adapters/speech/kokoro/test_server.py` (the stalled-connection test now sends a `Host` header, as every real client does):

Edit 1 of 4. Replace:

```python
        read_timeout: float = server.READ_TIMEOUT,
    ):
```

with:

```python
        read_timeout: float = server.READ_TIMEOUT,
        allowed_origins: frozenset[str] = frozenset(),
    ):
```

Edit 2 of 4. Replace:

```python
        service = server.SpeechService(self.cache_dir, VOICES, self.synth, "test-engine/1")
        self.server = server.EngineServer(("127.0.0.1", 0), service, idle, read_timeout)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
```

with:

```python
        service = server.SpeechService(self.cache_dir, VOICES, self.synth, "test-engine/1")
        self.server = server.EngineServer(("127.0.0.1", 0), service, idle, read_timeout, allowed_origins)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
```

Edit 3 of 4. Replace:

```python
        stalled = socket.create_connection(("127.0.0.1", self.port))
        stalled.sendall(b"POST /api/speech HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{")
        stalled.settimeout(3)
```

with:

```python
        stalled = socket.create_connection(("127.0.0.1", self.port))
        head = f"POST /api/speech HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\nContent-Type: application/json\r\n"
        stalled.sendall(head.encode() + b"Content-Length: 100\r\n\r\n{")
        stalled.settimeout(3)
```

Edit 4 of 4. Replace:

```python

class DeviceTest(unittest.TestCase):
```

with:

```python

class BrowserAccessTest(unittest.TestCase):
    APP = "tauri://localhost"

    def setUp(self) -> None:
        ServerTest.start(self, allowed_origins=frozenset({self.APP}))  # type: ignore[arg-type]

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    request = ServerTest.request

    def test_answers_an_allowed_origin_and_says_so(self) -> None:
        body = json.dumps({"text": "Hi.", "voice": "af_heart"}).encode()
        status, headers, data = self.request("POST", "/api/speech", body, {"Origin": self.APP})
        self.assertEqual(status, 200)
        self.assertEqual(headers["Access-Control-Allow-Origin"], self.APP)
        self.assertEqual(headers["Vary"], "Origin")
        audio = json.loads(data)["audio"]
        status, headers, _ = self.request("GET", audio, headers={"Origin": self.APP})
        self.assertEqual((status, headers["Access-Control-Allow-Origin"]), (200, self.APP))

    def test_answers_the_preflight_from_an_allowed_origin(self) -> None:
        status, headers, _ = self.request(
            "OPTIONS", "/api/speech", headers={"Origin": self.APP, "Access-Control-Request-Method": "POST"}
        )
        self.assertEqual(status, 204)
        self.assertEqual(headers["Access-Control-Allow-Origin"], self.APP)
        self.assertEqual(headers["Access-Control-Allow-Methods"], "GET, POST")
        self.assertEqual(headers["Access-Control-Allow-Headers"], "Content-Type")

    def test_refuses_any_other_origin(self) -> None:
        for method in ("OPTIONS", "GET", "POST"):
            status, headers, _ = self.request(method, "/api/voices", b"{}", {"Origin": "https://evil.example"})
            self.assertEqual(status, 403, method)
            self.assertNotIn("Access-Control-Allow-Origin", headers)
        self.assertEqual(self.synth.calls, [])

    def test_answers_requests_without_an_origin_as_before(self) -> None:
        status, headers, _ = self.request("GET", "/api/voices")
        self.assertEqual(status, 200)
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_refuses_a_request_addressed_to_another_host_name(self) -> None:
        status, _, data = self.request("GET", "/api/voices", headers={"Host": f"evil.example:{self.port}"})
        self.assertEqual(status, 403)
        self.assertIn("127.0.0.1 or localhost", json.loads(data)["error"])
        status, _, _ = self.request("GET", "/api/voices", headers={"Host": f"localhost:{self.port}"})
        self.assertEqual(status, 200)


class DeviceTest(unittest.TestCase):
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd adapters/speech/kokoro && uv run python -m unittest test_server 2>&1 | tail -3; cd -
```

Expected: FAIL, `Ran 37 tests` and `FAILED (errors=57)`. Every server test errors with `TypeError: EngineServer.__init__() takes from 3 to 5 positional arguments but 6 were given`.

- [ ] **Step 3: Allow origins, answer the preflight, and check the host**

In `adapters/speech/kokoro/server.py`:

Edit 1 of 8. Replace:

```python
                     [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]

Endpoints (127.0.0.1 only):
    GET  /api/voices              -> ["af_heart", ...]
```

with:

```python
                     [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]
                     [--allow-origin ORIGIN ...]

Endpoints (127.0.0.1 only; requests must be addressed to 127.0.0.1 or localhost, and a browser page may call
them only from an origin given with --allow-origin):
    GET  /api/voices              -> ["af_heart", ...]
```

Edit 2 of 8. Replace:

```python

    def do_GET(self) -> None:
        with self.server.busy():
```

with:

```python

    def allowed_origin(self) -> str | None:
        """The request's Origin when it's one this server allows browsers to call from, else None."""
        origin = self.headers.get("Origin")
        return origin if origin in self.server.allowed_origins else None

    def admitted(self) -> bool:
        """Refuse (403) a request addressed to another host name (DNS rebinding) or from an origin not allowed."""
        port = self.server.server_address[1]
        if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            self.send_json(403, {"error": "This engine only answers requests addressed to 127.0.0.1 or localhost."})
            return False
        if self.headers.get("Origin") is not None and self.allowed_origin() is None:
            self.send_json(403, {"error": "This origin may not call the speech engine."})
            return False
        return True

    def end_headers(self) -> None:
        # Every answer to an allowed origin says so, so its page may read it.
        origin = self.allowed_origin()
        if origin is not None:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        # A browser's preflight before a cross-origin POST with a JSON body.
        if not self.admitted():
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        if not self.admitted():
            return
        with self.server.busy():
```

Edit 3 of 8. Replace:

```python
    def do_POST(self) -> None:
        with self.server.busy():
```

with:

```python
    def do_POST(self) -> None:
        if not self.admitted():
            return
        with self.server.busy():
```

Edit 4 of 8. Replace:

```python
            try:
                # Requiring JSON makes browsers preflight cross-site requests, which this server never allows,
                # so other web pages can't make it synthesize.
                content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
```

with:

```python
            try:
                # Requiring JSON makes browsers preflight cross-site requests, which this server allows only for
                # --allow-origin origins, so other web pages can't make it synthesize.
                content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
```

Edit 5 of 8. Replace:

```python
        read_timeout: float = READ_TIMEOUT,
    ):
```

with:

```python
        read_timeout: float = READ_TIMEOUT,
        allowed_origins: frozenset[str] = frozenset(),
    ):
```

Edit 6 of 8. Replace:

```python
        self.read_timeout = read_timeout
        self._active = 0
```

with:

```python
        self.read_timeout = read_timeout
        self.allowed_origins = allowed_origins
        self._active = 0
```

Edit 7 of 8. Replace:

```python
    parser.add_argument("--log-level", choices=("debug", "info", "warning"), default="info")
    args = parser.parse_args()
```

with:

```python
    parser.add_argument("--log-level", choices=("debug", "info", "warning"), default="info")
    parser.add_argument("--allow-origin", action="append", default=[], metavar="ORIGIN",
                        help="let browser pages from this origin call the engine, e.g. tauri://localhost (repeatable)")
    args = parser.parse_args()
```

Edit 8 of 8. Replace:

```python
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle)
    port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
```

with:

```python
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle, allowed_origins=frozenset(args.allow_origin))
    port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
```

- [ ] **Step 4: Run the tests**

```bash
cd adapters/speech/kokoro && uv run python -m unittest test_server 2>&1 | tail -3; cd -
```

Expected: `Ran 37 tests` and `OK`.

- [ ] **Step 5: The experiment's proxy sends the engine's own host**

Without this, the Host check refuses every request the experiment page proxies.

In `experiments/day3-timing/web/vite.config.ts`:

Replace:

```ts
      "/api": process.env.VOISYNK_ENGINE_URL || "http://127.0.0.1:8787",
```

with:

```ts
      // changeOrigin: the engine only answers requests addressed to 127.0.0.1 or localhost (its own host).
      "/api": { target: process.env.VOISYNK_ENGINE_URL || "http://127.0.0.1:8787", changeOrigin: true },
```

```bash
npm run typecheck
```

Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add adapters/speech/kokoro experiments/day3-timing/web/vite.config.ts
git commit -m "engine: answer the desktop app's window (--allow-origin), and only its own host name"
```

---

### Task 5: The engine exits with the app, stays small and warm, and keeps a readable log

Five changes the app needs, each found or measured while using the prototype:
- **`--exit-with PID`:** the engine stops itself once that process is gone, so a crashed or killed app doesn't leave about 2 GB behind.
- **GPU memory:** PyTorch kept every request's Apple GPU buffers for reuse. Each text has its own length, so they were almost never reused: the engine grew about 45 MB a request (14 GB in a day), macOS swapped it out, and the first request after a pause took 4–16 s. Emptying the MPS cache after each synthesis keeps it near 2 GB, and isn't slower.
- **`--keep-warm MINUTES`:** even at 2 GB, macOS pages an idle engine out within minutes on a busy Mac (1.3–3.6 s for the first request after 12–20 idle minutes). Speaking one short word after each quiet spell keeps that at 0.6–0.8 s. It isn't activity: `--idle-exit` still happens.
- **Audio without word timings:** Kokoro sometimes gives audio but no timestamps. The engine now logs a warning and returns the audio with `"words": []`, so it plays without highlighting instead of failing the reading.
- **A log people can follow:** `HH:MM:SS  message`, warnings and errors named, one line per request with the start of its text, and Kokoro's speed figures at debug level.

**Files:**
- Modify: `adapters/speech/kokoro/server.py`, `adapters/speech/kokoro/kokoro_engine.py`
- Test: `adapters/speech/kokoro/test_server.py`

- [ ] **Step 1: Write the failing tests**

In `adapters/speech/kokoro/test_server.py`:

Edit 1 of 6. Replace:

```python
import json
import logging
import socket
import tempfile
import threading
```

with:

```python
import json
import logging
import os
import socket
import subprocess
import sys
import tempfile
import threading
```

Edit 2 of 6. Replace:

```python
        stalled.close()

    def test_logs_each_speech_request_with_its_timing(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="INFO") as logs:
```

with:

```python
        stalled.close()

    def test_logs_each_speech_request_in_plain_words_with_the_start_of_its_text(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="INFO") as logs:
```

Edit 3 of 6. Replace:

```python
            self.speak({"text": "Hi.", "voice": "zz_nobody"})
        lines = "\n".join(logs.output)
        self.assertRegex(lines, r"speech af_heart · 9 chars · miss · [\d.]+s · 2 words")
        self.assertRegex(lines, r"speech af_heart · 9 chars · hit · \d+ ms · 2 words")
        self.assertIn("WARNING:voisynk.server:speech request failed: 400 Unknown voice 'zz_nobody'", lines)

```

with:

```python
            self.speak({"text": "Hi.", "voice": "zz_nobody"})
        lines = "\n".join(logs.output)
        self.assertRegex(lines, r'made 9 characters in [\d.]+s · "Hi there\."')
        self.assertIn('from the cache · 9 characters · "Hi there."', lines)
        self.assertIn("WARNING:voisynk.server:speech request failed: 400 Unknown voice 'zz_nobody'", lines)

```

Edit 4 of 6. Replace:

```python
        self.assertEqual([call.args[1] for call in synthesize.call_args_list], ["af_heart", "bf_emma"])


class BrowserAccessTest(unittest.TestCase):
```

with:

```python
        self.assertEqual([call.args[1] for call in synthesize.call_args_list], ["af_heart", "bf_emma"])

    def test_keeping_warm_speaks_one_short_word_and_says_so(self) -> None:
        with mock.patch.object(kokoro_engine, "synthesize") as synthesize, self.assertLogs("voisynk.engine") as logs:
            kokoro_engine.keep_warm("bf_emma")
        self.assertEqual(synthesize.call_args.args[:2], ("Ready.", "bf_emma"))
        self.assertRegex(logs.output[0], r"kept the voice ready \([\d.]+s\)")


class LogFormatTest(unittest.TestCase):
    def line(self, level: int, message: str) -> str:
        record = logging.LogRecord("voisynk.server", level, __file__, 1, message, None, None)
        record.created = time.mktime((2026, 10, 23, 11, 5, 2, 0, 0, -1))
        return server.LogFormat().format(record)

    def test_writes_the_time_and_the_message(self) -> None:
        self.assertEqual(self.line(logging.INFO, "made 9 characters"), "11:05:02  made 9 characters")

    def test_names_warnings_and_errors(self) -> None:
        self.assertEqual(self.line(logging.WARNING, "slow"), "11:05:02  WARNING  slow")
        self.assertEqual(self.line(logging.ERROR, "broke"), "11:05:02  ERROR  broke")

    def test_quotes_the_start_of_a_text_on_one_line(self) -> None:
        self.assertEqual(server.quote("Short."), '"Short."')
        self.assertEqual(server.quote("Two\n  lines\there."), '"Two lines here."')
        self.assertEqual(server.quote("x" * 60), '"' + "x" * 40 + '…"')


class KeepWarmTest(unittest.TestCase):
    """macOS pages an idle engine out, and the first reading after a pause then waits seconds for it to return."""

    start = ServerTest.start
    stop = ServerTest.stop
    tearDown = ServerTest.tearDown
    request = ServerTest.request

    def keep_warm(self, every: float) -> list[float]:
        warmed: list[float] = []
        self.server.keep_warm(every, lambda: warmed.append(time.monotonic()))
        return warmed

    def test_warms_again_after_each_quiet_spell(self) -> None:
        self.start()  # type: ignore[call-arg]
        warmed = self.keep_warm(0.15)
        time.sleep(0.8)
        self.assertGreaterEqual(len(warmed), 2)

    def test_leaves_the_engine_alone_while_requests_keep_coming(self) -> None:
        self.start()  # type: ignore[call-arg]
        warmed = self.keep_warm(0.4)
        for _ in range(5):
            time.sleep(0.12)
            self.request("GET", "/api/voices")
        self.assertEqual(warmed, [])

    def test_does_not_count_as_activity_for_idle_exit(self) -> None:
        self.start(idle=0.3)  # type: ignore[call-arg]
        self.keep_warm(0.1)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())


class BrowserAccessTest(unittest.TestCase):
```

Edit 5 of 6. Replace:

```python


class DeviceTest(unittest.TestCase):
    def gpus(self, mps: bool, cuda: bool):
```

with:

```python


class ExitWithTest(unittest.TestCase):
    def test_calls_back_once_the_watched_process_has_ended(self) -> None:
        process = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(0.3)"])
        gone = threading.Event()
        server.exit_with(process.pid, gone.set, interval=0.05)
        self.assertFalse(gone.wait(0.1))  # still running
        process.wait()
        self.assertTrue(gone.wait(2))

    def test_knows_a_live_process_from_a_gone_one(self) -> None:
        self.assertTrue(server.alive(os.getpid()))
        process = subprocess.Popen([sys.executable, "-c", "pass"])
        process.wait()
        self.assertFalse(server.alive(process.pid))


class DeviceTest(unittest.TestCase):
    def gpus(self, mps: bool, cuda: bool):
```

Edit 6 of 6. Replace:

```python


class QuietPhonemizerTest(unittest.TestCase):
    def test_phonemizer_warnings_stay_out_of_the_engine_log(self) -> None:
```

with:

```python


class GpuMemoryTest(unittest.TestCase):
    """Each text has its own length, so the Apple GPU's cached buffers are rarely reused: they must go back."""

    def synthesize(self, device: str, pipeline) -> mock.Mock:
        with mock.patch.object(kokoro_engine, "_device", device), mock.patch.object(
            kokoro_engine, "_pipeline_for", return_value=pipeline
        ), mock.patch("torch.mps.empty_cache") as empty_cache, tempfile.TemporaryDirectory() as tmp:
            try:
                kokoro_engine.synthesize("Hello.", "af_heart", Path(tmp) / "out.wav")
            except kokoro_engine.SynthesisError:
                pass
        return empty_cache

    @staticmethod
    def speaking(*_args, **_kwargs):
        import torch

        token = mock.Mock(text="Hello", start_ts=0.0, end_ts=0.4)
        yield mock.Mock(audio=torch.zeros(9600), tokens=[token])

    @staticmethod
    def failing(*_args, **_kwargs):
        raise RuntimeError("boom")
        yield

    def test_empties_the_gpu_cache_after_each_synthesis(self) -> None:
        self.synthesize("mps", self.speaking).assert_called_once()

    def test_empties_it_when_synthesis_fails_too(self) -> None:
        self.synthesize("mps", self.failing).assert_called_once()

    def test_leaves_other_devices_alone(self) -> None:
        self.synthesize("cpu", self.speaking).assert_not_called()


class QuietPhonemizerTest(unittest.TestCase):
    def test_phonemizer_warnings_stay_out_of_the_engine_log(self) -> None:
```

- [ ] **Step 2: Run them to see them fail**

```bash
cd adapters/speech/kokoro && uv run python -m unittest test_server 2>&1 | tail -3; cd -
```

Expected: FAIL, `Ran 49 tests` and `FAILED (failures=3, errors=9)`:
- `AttributeError: module 'server' has no attribute 'exit_with'` (and `'alive'`, `'LogFormat'`, `'quote'`)
- `AttributeError: 'EngineServer' object has no attribute 'keep_warm'`
- `AttributeError: module 'kokoro_engine' has no attribute 'keep_warm'`
- `test_empties_the_gpu_cache_after_each_synthesis` and `test_empties_it_when_synthesis_fails_too`: `AssertionError: Expected 'empty_cache' to have been called once. Called 0 times.`
- `test_logs_each_speech_request_in_plain_words_with_the_start_of_its_text`: `Regex didn't match: 'made 9 characters in [\d.]+s · "Hi there\."'`

- [ ] **Step 3: The synthesis side**

In `adapters/speech/kokoro/kokoro_engine.py`:

Edit 1 of 5. Replace:

```python

def _has_letter_or_digit(text: str) -> bool:
```

with:

```python

def _release_gpu_memory() -> None:
    """Give the Apple GPU's cached buffers back after a synthesis.

    PyTorch keeps them for reuse, but each text has its own length, so they're rarely reused: the engine grew
    by about 45 MB a request (14 GB in a day), macOS swapped it out while idle, and the first request after a
    pause waited 5-15 s for it to come back. Emptying the cache keeps it at about 2 GB, and is no slower.
    """
    if _device == "mps":
        import torch

        torch.mps.empty_cache()


def _has_letter_or_digit(text: str) -> bool:
```

Edit 2 of 5. Replace:

```python

    Returns the timed words ({text, start, end} in seconds, continuous across chunks).
    Raises SynthesisError when Kokoro fails or produces no audio or no word timestamps.
    """
```

with:

```python

    Returns the timed words ({text, start, end} in seconds, continuous across chunks); none when Kokoro gave
    audio without word timestamps (it then plays without highlighting rather than failing the whole reading).
    Raises SynthesisError when Kokoro fails or produces no audio.
    """
```

Edit 3 of 5. Replace:

```python
        raise SynthesisError(f"Kokoro could not synthesize with voice {voice}: {err}") from err
    if offset == 0:
```

with:

```python
        raise SynthesisError(f"Kokoro could not synthesize with voice {voice}: {err}") from err
    finally:
        _release_gpu_memory()
    if offset == 0:
```

Edit 4 of 5. Replace:

```python
    if not words:
        raise SynthesisError(f"Kokoro produced audio but no word timestamps for voice {voice}.")
    took = time.perf_counter() - started
    log.info(
        "synthesized %.1fs of audio in %.1fs (%.1fx real-time speed) · first chunk %.1fs · %s",
```

with:

```python
    if not words:
        log.warning("Kokoro gave audio but no word timestamps for %r (voice %s); it plays without highlighting", text[:60], voice)
    took = time.perf_counter() - started
    log.debug(
        "synthesized %.1fs of audio in %.1fs (%.1fx real-time speed) · first chunk %.1fs · %s",
```

Edit 5 of 5. Replace:

```python
    log.info("warm-up done in %.1fs", time.perf_counter() - started)
```

with:

```python
    log.info("warm-up done in %.1fs", time.perf_counter() - started)


def keep_warm(voice: str) -> None:
    """Speak one short word and throw it away, so the model stays in memory while the engine waits."""
    started = time.perf_counter()
    with tempfile.TemporaryDirectory() as tmp:
        synthesize("Ready.", voice, Path(tmp) / "warm.wav")
    log.info("kept the voice ready (%.1fs)", time.perf_counter() - started)
```

- [ ] **Step 4: The server side**

In `adapters/speech/kokoro/server.py`:

Edit 1 of 10. Replace:

```python
                     [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]
                     [--allow-origin ORIGIN ...]

```

with:

```python
                     [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]
                     [--allow-origin ORIGIN ...] [--exit-with PID]

```

Edit 2 of 10. Replace:

```python
log = logging.getLogger("voisynk.server")

```

with:

```python
log = logging.getLogger("voisynk.server")
# How much of a text its log line quotes: enough to tell which piece of a reading it is.
QUOTE_LENGTH = 40


def quote(text: str) -> str:
    """The start of `text` on one line, in quotes, for the log."""
    flat = " ".join(text.split())
    return f'"{flat[:QUOTE_LENGTH]}…"' if len(flat) > QUOTE_LENGTH else f'"{flat}"'


class LogFormat(logging.Formatter):
    """'11:05:02  message' for the log people read; warnings and errors say what they are."""

    def format(self, record: logging.LogRecord) -> str:
        level = f"{record.levelname}  " if record.levelno >= logging.WARNING else ""
        line = f"{self.formatTime(record, '%H:%M:%S')}  {level}{record.getMessage()}"
        if record.exc_info:
            line += "\n" + self.formatException(record.exc_info)
        return line

```

Edit 3 of 10. Replace:

```python
        started = time.perf_counter()
        label = f"speech {voice} · {len(text):,} chars"
        key = self.key(text, voice)
```

with:

```python
        started = time.perf_counter()
        about = f"{len(text):,} characters · {quote(text)}"
        key = self.key(text, voice)
```

Edit 4 of 10. Replace:

```python
        if cached is not None:
            log.info("%s · hit · %.0f ms · %d words", label, (time.perf_counter() - started) * 1000, len(cached["words"]))
            return cached
```

with:

```python
        if cached is not None:
            log.info("from the cache · %s", about)
            return cached
```

Edit 5 of 10. Replace:

```python
            if cached is not None:
                log.info("%s · hit after waiting · %.1fs · %d words", label, time.perf_counter() - started, len(cached["words"]))
                return cached
```

with:

```python
            if cached is not None:
                log.info("from the cache, after a wait of %.1fs · %s", time.perf_counter() - started, about)
                return cached
```

Edit 6 of 10. Replace:

```python
            self._write_atomically(self.cache_dir / f"{key}.json", json.dumps(result).encode())
            log.info("%s · miss · %.1fs · %d words", label, time.perf_counter() - started, len(words))
            return result
```

with:

```python
            self._write_atomically(self.cache_dir / f"{key}.json", json.dumps(result).encode())
            log.info("made %s characters in %.1fs · %s", f"{len(text):,}", time.perf_counter() - started, quote(text))
            return result
```

Edit 7 of 10. Replace:

```python

    def _exit_when_idle(self, limit: float) -> None:
```

with:

```python

    def keep_warm(self, every: float, warm: Callable[[], None]) -> None:
        """Run `warm` after each `every` seconds without requests, under the synthesis lock.

        macOS pages an idle engine out of memory, and the first reading after a pause then waited 1-4 s for it to
        come back (0.4 s warm). It isn't activity: idle exit, if set, still happens.
        """

        def loop() -> None:
            last_warm = time.monotonic()
            while True:
                time.sleep(min(every / 4, 5.0))
                with self._activity:
                    quiet = self._active == 0 and time.monotonic() - max(self._last_activity, last_warm) >= every
                if quiet:
                    self.service.warm_up(warm)
                    last_warm = time.monotonic()

        threading.Thread(target=loop, daemon=True).start()

    def _exit_when_idle(self, limit: float) -> None:
```

Edit 8 of 10. Replace:

```python

def positive_minutes(value: str) -> float:
```

with:

```python

def alive(pid: int) -> bool:
    """Whether process `pid` still exists."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True  # it exists, but belongs to someone else
    return True


def exit_with(pid: int, on_gone: Callable[[], None], interval: float = 1.0) -> threading.Thread:
    """Call `on_gone` once process `pid` has ended: a host app that crashes or is killed takes the engine with it."""

    def watch() -> None:
        while alive(pid):
            time.sleep(interval)
        log.info("process %d is gone; exiting", pid)
        on_gone()

    thread = threading.Thread(target=watch, daemon=True)
    thread.start()
    return thread


def positive_minutes(value: str) -> float:
```

Edit 9 of 10. Replace:

```python
                        help="let browser pages from this origin call the engine, e.g. tauri://localhost (repeatable)")
    args = parser.parse_args()
    logging.basicConfig(level=args.log_level.upper(), format="%(asctime)s %(levelname)-7s %(message)s", datefmt="%H:%M:%S")
    # Only at debug: torch's and Kokoro's warnings about internals on every start (dropout, weight_norm, …),
```

with:

```python
                        help="let browser pages from this origin call the engine, e.g. tauri://localhost (repeatable)")
    parser.add_argument("--exit-with", type=int, metavar="PID", help="exit when this process (the host app) has ended")
    parser.add_argument("--keep-warm", type=positive_minutes, metavar="MINUTES",
                        help="speak a short word after this many idle minutes, so macOS keeps the model in memory")
    args = parser.parse_args()
    handler = logging.StreamHandler()
    handler.setFormatter(LogFormat())
    logging.basicConfig(level=args.log_level.upper(), handlers=[handler])
    # Only at debug: torch's and Kokoro's warnings about internals on every start (dropout, weight_norm, …),
```

Edit 10 of 10. Replace:

```python
        threading.Thread(target=server.warm_up, args=(lambda: kokoro_engine.warm_up(voices),), daemon=True).start()
    # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
```

with:

```python
        threading.Thread(target=server.warm_up, args=(lambda: kokoro_engine.warm_up(voices),), daemon=True).start()
    if args.keep_warm:
        server.keep_warm(args.keep_warm * 60, lambda: kokoro_engine.keep_warm(voices[0]))
    # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    if args.exit_with:
        exit_with(args.exit_with, lambda: os.kill(os.getpid(), signal.SIGTERM))
    try:
```

- [ ] **Step 5: Run the tests**

```bash
cd adapters/speech/kokoro && uv run python -m unittest test_server 2>&1 | tail -3; cd -
```

Expected: `Ran 49 tests` and `OK`.

- [ ] **Step 6: Check the keep-warm on the real engine**

This loads the model (it's already downloaded). A throwaway cache keeps your real one untouched; 0.1 minutes is 6 s.

```bash
cd adapters/speech/kokoro
C=$(mktemp -d)
(uv run --quiet server.py --port 0 --keep-warm 0.1 --cache-dir "$C" > "$C/log" 2>&1 &)
sleep 100; pkill -f "cache-dir $C"   # a cold model load took about 45 s
grep -E 'engine on|warm-up done|kept the voice ready' "$C/log"
cd -
```

Expected: an `engine on http://127.0.0.1:…` line, `warm-up done in …s`, then a `kept the voice ready (0.3s)` line (or similar) about every 6 s, each line starting `HH:MM:SS  `.

- [ ] **Step 7: Commit**

```bash
git add adapters/speech/kokoro
git commit -m "engine: exit with the app, stay small and warm, and keep a log people can follow"
```

---

### Task 6: The `voisynk-mac` helper

A Swift command-line tool the app runs. Each command prints one line of JSON and exits: 0 on success, 2 when a permission is missing (`{"error", "code"}`), 1 for anything else (`{"error"}`). Coordinates are global screen points with the origin at the main display's top-left, as in Accessibility and Tauri.

- **`selection`:** the text comes from the app's own ⌘C copy, with the clipboard restored exactly, because some apps' Accessibility text runs paragraphs together ("perception.The three steps"). Accessibility gives where the selection is, and the text when copying gives nothing.
- **`capture-text --rect x,y,w,h`:** ScreenCaptureKit captures the rect, and Vision reads it. The reading order joins a paragraph's wrapped lines with spaces (Core treats a line start as a sentence start), rejoins hyphenated words, keeps list items on their own lines, and starts a paragraph at a gap over 1.2 × the median line height.
- **`permissions`:** whether Accessibility and Screen Recording are granted.

Everything testable lives in the `VoisynkMacCore` library; the executable holds only the system calls.

**Files:**
- Create: `adapters/macos/Package.swift`, `adapters/macos/Sources/VoisynkMacCore/{Output,ReadingOrder,Recognize}.swift`, `adapters/macos/Sources/voisynk-mac/main.swift`
- Test: `adapters/macos/Tests/VoisynkMacCoreTests/VoisynkMacCoreTests.swift`
- Modify: `.gitignore`

- [ ] **Step 1: The package and its tests**

Create `adapters/macos/Package.swift`:

```swift
// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "voisynk-mac",
    platforms: [.macOS("15.2")],
    targets: [
        // The pure logic, tested without the screen or permissions.
        .target(name: "VoisynkMacCore"),
        // The command-line helper the desktop app runs: selection, capture-text, permissions.
        .executableTarget(name: "voisynk-mac", dependencies: ["VoisynkMacCore"]),
        .testTarget(name: "VoisynkMacCoreTests", dependencies: ["VoisynkMacCore"]),
    ]
)
```

Create `adapters/macos/Tests/VoisynkMacCoreTests/VoisynkMacCoreTests.swift`. The last two tests draw text into an image and run real recognition on it:

```swift
import XCTest
@testable import VoisynkMacCore

/// A box on line `row` (0-based, 0.04 tall, rows 0.05 apart) starting at `x`.
private func box(_ text: String, row: Double, x: Double = 0.1, gapBefore: Double = 0) -> TextBox {
    TextBox(text: text, x: x, y: 0.1 + row * 0.05 + gapBefore, width: 0.3, height: 0.04)
}

final class ReadingOrderTests: XCTestCase {
    func testReadsTopToBottomThenLeftToRight() {
        let boxes = [box("third", row: 1), box("second", row: 0, x: 0.5), box("first", row: 0)]
        XCTAssertEqual(readingOrder(boxes).text, "first second third")
        XCTAssertEqual(readingOrder(boxes).lines, 2)
    }

    func testJoinsTheLinesOfAParagraphWithSpaces() {
        let boxes = [box("A sentence that wraps", row: 0), box("onto the next line.", row: 1)]
        XCTAssertEqual(readingOrder(boxes).text, "A sentence that wraps onto the next line.")
    }

    func testRejoinsAWordHyphenatedAtALineEnd() {
        let boxes = [box("an exam-", row: 0), box("ple of it", row: 1)]
        XCTAssertEqual(readingOrder(boxes).text, "an example of it")
    }

    func testKeepsAHyphenBeforeACapitalOrANumber() {
        let boxes = [box("Wi-", row: 0), box("Fi and 2-", row: 1), box("3 times", row: 2)]
        XCTAssertEqual(readingOrder(boxes).text, "Wi- Fi and 2- 3 times")
    }

    func testKeepsEachListItemOnItsOwnLine() {
        let boxes = [
            box("Description", row: 0), box("• feat: Add entities and DTOs for", row: 1), box("unit management", row: 2),
            box("• Merge branch 'main'", row: 3), box("2) Refactor units", row: 4),
        ]
        XCTAssertEqual(
            readingOrder(boxes).text,
            "Description\n• feat: Add entities and DTOs for unit management\n• Merge branch 'main'\n2) Refactor units")
    }

    func testStartsAParagraphAfterABigGap() {
        let boxes = [box("First paragraph.", row: 0), box("Second paragraph.", row: 1, gapBefore: 0.06)]
        XCTAssertEqual(readingOrder(boxes).text, "First paragraph.\n\nSecond paragraph.")
    }

    func testIgnoresEmptyBoxes() {
        XCTAssertEqual(readingOrder([box("  ", row: 0)]).text, "")
        XCTAssertEqual(readingOrder([]).lines, 0)
    }
}

final class OutputTests: XCTestCase {
    func testWritesASelectionWithAndWithoutBounds() {
        let withBounds = SelectionResult(
            text: "Hi", bounds: Bounds(x: 1, y: 2, width: 3, height: 4), app: "Safari", method: "accessibility")
        XCTAssertEqual(
            json(withBounds),
            #"{"app":"Safari","bounds":{"height":4,"width":3,"x":1,"y":2},"method":"accessibility","text":"Hi"}"#)
        let without = SelectionResult(text: "", bounds: nil, app: "Terminal", method: "copy")
        XCTAssertEqual(json(without), #"{"app":"Terminal","bounds":null,"method":"copy","text":""}"#)
    }

    func testWritesAFailureWithItsExitCode() {
        XCTAssertEqual(Failure.accessibility.exitCode, 2)
        XCTAssertTrue(json(Failure.screenRecording).contains(#""code":"screen-recording""#))
        XCTAssertEqual(Failure("boom").exitCode, 1)
        XCTAssertEqual(json(Failure("boom")), #"{"error":"boom"}"#)
    }

    func testParsesARect() throws {
        XCTAssertEqual(try parseRect("10, 20,300,40.5"), Bounds(x: 10, y: 20, width: 300, height: 40.5))
        XCTAssertThrowsError(try parseRect("10,20,0,40"))
        XCTAssertThrowsError(try parseRect("10,20,30"))
        XCTAssertThrowsError(try parseRect("a,b,c,d"))
    }
}

final class RecognizeTests: XCTestCase {
    /// A white image with each line of `lines` drawn in black, top to bottom; "" leaves a blank line.
    private func image(_ lines: [String]) -> CGImage {
        let width = 900, lineHeight = 44
        let height = lineHeight * (lines.count + 1)
        let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let font = CTFontCreateWithName("Helvetica" as CFString, 26, nil)
        for (i, line) in lines.enumerated() where !line.isEmpty {
            let attributes: [CFString: Any] = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: CGColor(red: 0, green: 0, blue: 0, alpha: 1)]
            let text = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, line as CFString, attributes as CFDictionary))
            context.textPosition = CGPoint(x: 20, y: CGFloat(height - lineHeight * (i + 1)))
            CTLineDraw(text, context)
        }
        return context.makeImage()!
    }

    func testRecognisesTextInReadingOrderWithParagraphs() throws {
        let result = try recognizeText(in: image([
            "Voisynk reads text aloud and highlights",
            "each word as it is spoken.",
            "",
            "A second paragraph follows here.",
        ]))
        XCTAssertEqual(
            result.text,
            "Voisynk reads text aloud and highlights each word as it is spoken.\n\nA second paragraph follows here.")
        XCTAssertEqual(result.lines, 3)
    }

    func testFindsNothingInABlankImage() throws {
        XCTAssertEqual(try recognizeText(in: image([""])).text, "")
    }
}
```

- [ ] **Step 2: Check the tests can't build yet**

```bash
cd adapters/macos && swift build --build-tests 2>&1 | grep error; cd -
```

Expected: FAIL, `error: 'macos': Source files for target VoisynkMacCore should be located under 'Sources/VoisynkMacCore'…`.

- [ ] **Step 3: The JSON output**

Create `adapters/macos/Sources/VoisynkMacCore/Output.swift`:

```swift
import Foundation

/// A rectangle in global screen points, top-left origin (the same space as Accessibility and Tauri).
public struct Bounds: Codable, Equatable {
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }
}

/// What `selection` prints.
public struct SelectionResult: Codable, Equatable {
    public var text: String
    public var bounds: Bounds?
    public var app: String
    /// "copy" (the app's own ⌘C copy, the usual way) or "accessibility" (when copying gave nothing).
    public var method: String

    public init(text: String, bounds: Bounds?, app: String, method: String) {
        self.text = text
        self.bounds = bounds
        self.app = app
        self.method = method
    }

    // Always write "bounds", as null when there's none.
    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(text, forKey: .text)
        try container.encode(bounds, forKey: .bounds)
        try container.encode(app, forKey: .app)
        try container.encode(method, forKey: .method)
    }
}

/// What `capture-text` prints.
public struct CaptureResult: Codable, Equatable {
    public var text: String
    public var lines: Int

    public init(text: String, lines: Int) {
        self.text = text
        self.lines = lines
    }
}

/// What `permissions` prints.
public struct PermissionsResult: Codable, Equatable {
    public var accessibility: Bool
    public var screenRecording: Bool

    public init(accessibility: Bool, screenRecording: Bool) {
        self.accessibility = accessibility
        self.screenRecording = screenRecording
    }
}

/// A failure: exit code 2 with `code` set when a permission is missing, else exit code 1.
public struct Failure: Error, Codable, Equatable {
    public var error: String
    /// "accessibility" or "screen-recording" when that permission is missing.
    public var code: String?

    public init(_ error: String, code: String? = nil) {
        self.error = error
        self.code = code
    }

    public var exitCode: Int32 { code == nil ? 1 : 2 }

    public static let accessibility = Failure(
        "Voisynk needs Accessibility permission to read selected text.", code: "accessibility")
    public static let screenRecording = Failure(
        "Voisynk needs Screen Recording permission to read text from the screen.", code: "screen-recording")
}

/// One line of JSON, keys sorted.
public func json<T: Encodable>(_ value: T) -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    let data = (try? encoder.encode(value)) ?? Data(#"{"error":"Could not encode the result."}"#.utf8)
    return String(decoding: data, as: UTF8.self)
}

/// Parse `--rect x,y,width,height` (points, top-left origin); width and height must be above 0.
public func parseRect(_ value: String) throws -> Bounds {
    let parts = value.split(separator: ",").map { Double($0.trimmingCharacters(in: .whitespaces)) }
    guard parts.count == 4, let x = parts[0], let y = parts[1], let width = parts[2], let height = parts[3],
          width > 0, height > 0
    else {
        throw Failure("--rect must be x,y,width,height in points, with a width and height above 0.")
    }
    return Bounds(x: x, y: y, width: width, height: height)
}
```

- [ ] **Step 4: The reading order**

Create `adapters/macos/Sources/VoisynkMacCore/ReadingOrder.swift`:

```swift
import Foundation

/// One piece of recognised text and where it is, in a top-left coordinate space (y grows downwards).
public struct TextBox: Equatable {
    public var text: String
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(text: String, x: Double, y: Double, width: Double, height: Double) {
        self.text = text
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }

    var midY: Double { y + height / 2 }
    var bottom: Double { y + height }
}

/// The boxes' text in reading order: top to bottom, left to right on each line. Lines of one paragraph are
/// joined with a space (Core treats a line start as a sentence start, so keeping wrapped lines apart would cut
/// sentences), and a word hyphenated at a line end is rejoined. A line that starts a list item ("• ", "- ",
/// "1. ") keeps its own line, so a list reads and shows as a list. A vertical gap larger than 1.2 × the median
/// line height starts a new paragraph, separated by a blank line.
public func readingOrder(_ boxes: [TextBox]) -> (text: String, lines: Int) {
    let present = boxes.filter { !$0.text.trimmingCharacters(in: .whitespaces).isEmpty }
    guard !present.isEmpty else { return ("", 0) }

    // Group into lines: a box joins the line whose middle it's level with (within half the smaller height).
    var lines: [[TextBox]] = []
    for box in present.sorted(by: { $0.midY < $1.midY }) {
        if let last = lines.last, let reference = last.first,
           abs(box.midY - reference.midY) < min(box.height, reference.height) / 2 {
            lines[lines.count - 1].append(box)
        } else {
            lines.append([box])
        }
    }
    let ordered = lines.map { $0.sorted { $0.x < $1.x } }
    let heights = ordered.map { line in line.map(\.height).max() ?? 0 }.sorted()
    let medianHeight = heights[heights.count / 2]

    var text = ""
    var previousBottom: Double?
    for line in ordered {
        let lineText = line.map { $0.text.trimmingCharacters(in: .whitespaces) }.joined(separator: " ")
        let top = line.map(\.y).min() ?? 0
        if let bottom = previousBottom {
            if top - bottom > 1.2 * medianHeight {
                text += "\n\n" + lineText
            } else if startsListItem(lineText) {
                text += "\n" + lineText
            } else if text.hasSuffix("-"), let first = lineText.first, first.isLowercase {
                text.removeLast()  // "exam-" + "ple" → "example"
                text += lineText
            } else {
                text += " " + lineText
            }
        } else {
            text = lineText
        }
        previousBottom = line.map(\.bottom).max()
    }
    return (text, ordered.count)
}

/// Whether a line starts a list item: a bullet or dash, or a number with "." or ")", then a space.
func startsListItem(_ line: String) -> Bool {
    line.range(of: #"^([•◦▪‣●○■□▸►–*-]|\d{1,3}[.)])\s"#, options: .regularExpression) != nil
}
```

- [ ] **Step 5: Recognition**

Create `adapters/macos/Sources/VoisynkMacCore/Recognize.swift`:

```swift
import CoreGraphics
import Vision

/// The text Vision recognises in `image` (on-device, accurate, with language correction), in reading order.
public func recognizeText(in image: CGImage) throws -> CaptureResult {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])

    // Vision's boxes are normalised with a bottom-left origin; flip them to top-left.
    let boxes = (request.results ?? []).compactMap { observation -> TextBox? in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox
        return TextBox(text: candidate.string, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
    }
    let ordered = readingOrder(boxes)
    return CaptureResult(text: ordered.text, lines: ordered.lines)
}
```

- [ ] **Step 6: The commands**

Create `adapters/macos/Sources/voisynk-mac/main.swift`:

```swift
// voisynk-mac: the desktop app's macOS helper. Each command prints one line of JSON and exits:
//   voisynk-mac selection                          the frontmost app's selected text, and where it is
//   voisynk-mac capture-text --rect x,y,w,h        the text recognised in that part of the screen (on-device)
//   voisynk-mac permissions                        whether Accessibility and Screen Recording are granted
// Exit codes: 0 success; 2 a permission is missing ({"error", "code"}); 1 any other failure ({"error"}).
import AppKit
import ApplicationServices
import ScreenCaptureKit
import VoisynkMacCore

@main
struct VoisynkMac {
    static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        do {
            switch args.first {
            case "selection":
                print(json(try selection()))
            case "capture-text":
                guard args.count == 3, args[1] == "--rect" else {
                    throw Failure("Usage: voisynk-mac capture-text --rect x,y,width,height")
                }
                print(json(try await captureText(in: parseRect(args[2]))))
            case "permissions":
                print(json(PermissionsResult(
                    accessibility: AXIsProcessTrusted(), screenRecording: CGPreflightScreenCaptureAccess())))
            default:
                throw Failure("Usage: voisynk-mac selection | capture-text --rect x,y,width,height | permissions")
            }
        } catch let failure as Failure {
            print(json(failure))
            exit(failure.exitCode)
        } catch {
            print(json(Failure(error.localizedDescription)))
            exit(1)
        }
    }
}

// MARK: - selection

/// The selected text, from the app's own copy (⌘C, clipboard restored): it keeps the line breaks between
/// paragraphs and list items, which some apps' Accessibility text runs together ("perception.The three steps").
/// Accessibility gives where the selection is, and the text when copying gives nothing.
func selection() throws -> SelectionResult {
    guard AXIsProcessTrusted() else { throw Failure.accessibility }
    let app = NSWorkspace.shared.frontmostApplication
    let name = app?.localizedName ?? ""
    let accessible = app.flatMap { selectedText(pid: $0.processIdentifier) }
    let bounds = accessible?.0.isEmpty == false ? accessible?.1 : nil
    let copied = copySelection()
    if !copied.isEmpty {
        return SelectionResult(text: copied, bounds: bounds, app: name, method: "copy")
    }
    return SelectionResult(text: accessible?.0 ?? "", bounds: bounds, app: name, method: "accessibility")
}

/// The focused element's selected text and its bounds, through the Accessibility interface.
func selectedText(pid: pid_t) -> (String, Bounds?)? {
    let application = AXUIElementCreateApplication(pid)
    var focused: CFTypeRef?
    guard AXUIElementCopyAttributeValue(application, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
          let element = focused, CFGetTypeID(element) == AXUIElementGetTypeID()
    else { return nil }
    let focusedElement = element as! AXUIElement
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(focusedElement, kAXSelectedTextAttribute as CFString, &value) == .success,
          let text = value as? String
    else { return nil }

    var bounds: Bounds?
    var range: CFTypeRef?
    if AXUIElementCopyAttributeValue(focusedElement, kAXSelectedTextRangeAttribute as CFString, &range) == .success,
       let range {
        var rectValue: CFTypeRef?
        if AXUIElementCopyParameterizedAttributeValue(
            focusedElement, kAXBoundsForRangeParameterizedAttribute as CFString, range, &rectValue) == .success,
           let rectValue, CFGetTypeID(rectValue) == AXValueGetTypeID() {
            var rect = CGRect.zero
            if AXValueGetValue(rectValue as! AXValue, .cgRect, &rect), rect.width > 0, rect.height > 0 {
                bounds = Bounds(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
            }
        }
    }
    return (text, bounds)
}

/// Copy the selection with ⌘C and read it, then put the clipboard back exactly as it was. "" when nothing was copied.
func copySelection() -> String {
    let pasteboard = NSPasteboard.general
    let saved: [[(NSPasteboard.PasteboardType, Data)]] = (pasteboard.pasteboardItems ?? []).map { item in
        item.types.compactMap { type in item.data(forType: type).map { (type, $0) } }
    }
    let before = pasteboard.changeCount

    let source = CGEventSource(stateID: .combinedSessionState)
    let keyC: CGKeyCode = 8
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: keyC, keyDown: down)
        event?.flags = .maskCommand
        event?.post(tap: .cghidEventTap)
    }
    let deadline = Date().addingTimeInterval(0.5)
    while pasteboard.changeCount == before, Date() < deadline {
        Thread.sleep(forTimeInterval: 0.02)
    }
    guard pasteboard.changeCount != before else { return "" }
    let text = pasteboard.string(forType: .string) ?? ""

    pasteboard.clearContents()
    let restored = saved.map { pairs -> NSPasteboardItem in
        let item = NSPasteboardItem()
        for (type, data) in pairs { item.setData(data, forType: type) }
        return item
    }
    if !restored.isEmpty { pasteboard.writeObjects(restored) }
    return text
}

// MARK: - capture-text

func captureText(in rect: Bounds) async throws -> CaptureResult {
    guard CGPreflightScreenCaptureAccess() else {
        _ = CGRequestScreenCaptureAccess()  // shows macOS's prompt the first time
        throw Failure.screenRecording
    }
    let area = CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)
    return try recognizeText(in: try await SCScreenshotManager.captureImage(in: area))
}
```

- [ ] **Step 7: Run the tests, and build the release helper the app uses**

```bash
cd adapters/macos
swift test 2>&1 | grep -E 'Executed|error'
swift build -c release 2>&1 | tail -1
.build/release/voisynk-mac permissions; echo "exit $?"
.build/release/voisynk-mac nonsense; echo "exit $?"
cd -
```

Expected:
- `Executed 12 tests, with 0 failures`
- the build ends with `Build of product 'voisynk-mac' complete!` (or `Compiling…` lines, then that)
- `permissions` prints `{"accessibility":…,"screenRecording":…}` with `exit 0` (the values depend on what your terminal was granted)
- `nonsense` prints `{"error":"Usage: voisynk-mac selection | capture-text --rect x,y,width,height | permissions"}` with `exit 1`

- [ ] **Step 8: Ignore the build folder, and commit**

In `.gitignore`:

Replace:

```
.superpowers/
```

with:

```
.superpowers/
.build/
```

```bash
git status --short
git add .gitignore adapters/macos
git commit -m "macos: the voisynk-mac helper: selected text, text on screen, permissions"
```

Expected before the commit: `git status` lists only `.gitignore` and `adapters/macos/` files, no `.build/`.

---

### Task 7: The app's backbone (Rust)

The Tauri app's Rust side: a menu-bar app (no Dock icon) with a tray menu, four windows created hidden (the panel, the reader window, the picker, settings), the global shortcuts, the settings file, the speech engine process, and the helper. The windows' pages come in Tasks 8 and 9; this task's checkpoint is `cargo test`.

The pure parts are their own modules with unit tests inside them, Rust style:
- `placement.rs`: where the panel goes, for each panel position setting.
- `settings.rs`: the settings and their defaults; a missing or unreadable value takes its default.
- `helper.rs`: running `voisynk-mac` and parsing its JSON and exit code.
- `engine.rs`: starting the engine (`--port 0 --device … --allow-origin … --exit-with <app pid> --keep-warm 3`), reading its address and readiness from its output, restarting it once, stopping it, and the log file.

`lib.rs` wires them together: windows, the tray menu, shortcuts, the read flows and the commands the windows call.

**Files:**
- Create: `apps/desktop/src-tauri/{Cargo.toml,build.rs,tauri.conf.json,capabilities/default.json,icons/make_icons.py}`, `apps/desktop/src-tauri/src/{main,lib,placement,settings,helper,engine}.rs`
- Generated: `apps/desktop/src-tauri/icons/{icon,tray}.png`, `apps/desktop/src-tauri/Cargo.lock`
- Modify: `.gitignore`

- [ ] **Step 1: The crate and its configuration**

Create `apps/desktop/src-tauri/Cargo.toml`:

```toml
[package]
name = "voisynk-desktop"
version = "0.0.0"
description = "Voisynk: reads text from anywhere aloud, highlighting each word."
edition = "2021"

[lib]
name = "voisynk_desktop_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = ["tray-icon", "image-png", "macos-private-api"] }
tauri-plugin-global-shortcut = "2"
tauri-plugin-autostart = "2"
tauri-plugin-store = "2"
tauri-plugin-clipboard-manager = "2"
tauri-plugin-dialog = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"

[target.'cfg(target_os = "macos")'.dependencies]
objc2-app-kit = { version = "0.3", features = ["NSWindow", "NSResponder"] }
```

Create `apps/desktop/src-tauri/build.rs`:

```rust
fn main() {
    tauri_build::build()
}
```

Create `apps/desktop/src-tauri/tauri.conf.json` (`macOSPrivateApi` allows the picker's transparent window; the windows are made in code):

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Voisynk",
  "version": "0.0.0",
  "identifier": "dev.voisynk.desktop",
  "build": {
    "devUrl": "http://localhost:1420",
    "frontendDist": "../dist",
    "beforeDevCommand": "npm run dev",
    "beforeBuildCommand": "npm run build"
  },
  "app": {
    "macOSPrivateApi": true,
    "windows": [],
    "security": { "csp": null }
  },
  "bundle": {
    "active": false,
    "icon": ["icons/icon.png"]
  }
}
```

Create `apps/desktop/src-tauri/capabilities/default.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "What Voisynk's windows may do.",
  "windows": ["panel", "reader", "picker", "settings"],
  "permissions": [
    "core:default",
    "core:window:allow-hide",
    "core:window:allow-show",
    "core:window:allow-set-size",
    "core:window:allow-set-focus",
    "core:window:allow-start-dragging",
    "dialog:allow-open"
  ]
}
```

- [ ] **Step 2: The icons**

Create `apps/desktop/src-tauri/icons/make_icons.py` (it draws both icons with the standard library only):

```python
"""Draws Voisynk's two icons without any image library: icons/tray.png (a menu-bar template "V") and
icons/icon.png (the app icon). Run: python3 icons/make_icons.py"""
import math, struct, zlib
from pathlib import Path

HERE = Path(__file__).parent

def png(path, size, pixel):
    rows = b"".join(b"\0" + b"".join(bytes(pixel(x, y)) for x in range(size)) for y in range(size))
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))

def segment_distance(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))

def v_coverage(x, y, size, thickness):
    """How much of pixel (x, y) the "V" covers, 0..1 (4x4 samples)."""
    left, right, bottom, top = (0.22 * size, 0.18 * size), (0.78 * size, 0.18 * size), (0.5 * size, 0.82 * size), None
    hits = 0
    for sx in range(4):
        for sy in range(4):
            px, py = x + (sx + 0.5) / 4, y + (sy + 0.5) / 4
            d = min(segment_distance(px, py, *left, *bottom), segment_distance(px, py, *right, *bottom))
            hits += d <= thickness / 2
    return hits / 16

png(HERE / "tray.png", 44, lambda x, y: (0, 0, 0, round(255 * v_coverage(x, y, 44, 6.5))))

def app_icon(x, y, size=512):
    inside = 48 <= x < size - 48 and 48 <= y < size - 48
    corner = min(abs(x - 48), abs(x - (size - 49))), min(abs(y - 48), abs(y - (size - 49)))
    if inside and (x < 48 + 90 or x > size - 49 - 90) and (y < 48 + 90 or y > size - 49 - 90):
        cx = 48 + 90 if x < size / 2 else size - 49 - 90
        cy = 48 + 90 if y < size / 2 else size - 49 - 90
        inside = math.hypot(x - cx, y - cy) <= 90
    if not inside:
        return (0, 0, 0, 0)
    c = v_coverage(x, y, size, 58)
    blue = (59, 91, 219)
    return tuple(round(b + (255 - b) * c) for b in blue) + (255,)

png(HERE / "icon.png", 512, app_icon)
```

```bash
python3 apps/desktop/src-tauri/icons/make_icons.py
ls -l apps/desktop/src-tauri/icons/*.png
```

Expected: `icon.png` (about 6.7 KB) and `tray.png` (about 370 bytes).

- [ ] **Step 3: Panel placement**

Create `apps/desktop/src-tauri/src/placement.rs`:

```rust
//! Where the floating panel goes: next to the picked text, or next to the mouse pointer.
//! Everything is in points with a top-left origin, like the helper's bounds and Tauri's logical positions.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.right() && y >= self.y && y < self.bottom()
    }
}

/// Where the panel goes (a setting): next to the picked text, next to the pointer, or a corner of the screen.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PanelPosition {
    /// Next to the picked text; next to the pointer when its position isn't known.
    #[default]
    Text,
    Pointer,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

/// Space between the picked text and the panel.
pub const GAP: f64 = 8.0;
/// Space between a corner panel and the edges of the screen's usable area.
pub const MARGIN: f64 = 16.0;
/// How far right of and below the pointer the panel goes when there's no text position.
pub const POINTER_OFFSET: f64 = 16.0;

/// Top-left corner for a panel of `size` (width, height): just below `anchor`, or just above it when the
/// room below is too small; without an anchor, right of and below `pointer`. Always kept inside `display`.
pub fn place_panel(size: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64), display: Rect) -> (f64, f64) {
    let (width, height) = size;
    let (x, y) = match anchor {
        Some(text) => {
            let below = text.bottom() + GAP;
            let y = if below + height <= display.bottom() { below } else { text.y - GAP - height };
            (text.x, y)
        }
        None => (pointer.0 + POINTER_OFFSET, pointer.1 + POINTER_OFFSET),
    };
    (
        clamp(x, display.x, display.right() - width),
        clamp(y, display.y, display.bottom() - height),
    )
}

/// Top-left corner for the panel at `position`. `work_area` is the usable part of the screen (without the menu
/// bar and Dock): corners sit MARGIN inside it, and every position stays within it.
pub fn place(position: PanelPosition, size: (f64, f64), anchor: Option<Rect>, pointer: (f64, f64), work_area: Rect) -> (f64, f64) {
    let (width, height) = size;
    let left = work_area.x + MARGIN;
    let right = work_area.right() - width - MARGIN;
    let top = work_area.y + MARGIN;
    let bottom = work_area.bottom() - height - MARGIN;
    let corner = |x: f64, y: f64| (clamp(x, work_area.x, work_area.right() - width), clamp(y, work_area.y, work_area.bottom() - height));
    match position {
        PanelPosition::Text => place_panel(size, anchor, pointer, work_area),
        PanelPosition::Pointer => place_panel(size, None, pointer, work_area),
        PanelPosition::TopLeft => corner(left, top),
        PanelPosition::TopRight => corner(right, top),
        PanelPosition::BottomLeft => corner(left, bottom),
        PanelPosition::BottomRight => corner(right, bottom),
    }
}

fn clamp(value: f64, low: f64, high: f64) -> f64 {
    value.min(high).max(low)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DISPLAY: Rect = Rect { x: 0.0, y: 0.0, width: 1440.0, height: 900.0 };
    const PANEL: (f64, f64) = (420.0, 200.0);

    fn text(x: f64, y: f64) -> Option<Rect> {
        Some(Rect { x, y, width: 300.0, height: 40.0 })
    }

    #[test]
    fn goes_just_below_the_text() {
        assert_eq!(place_panel(PANEL, text(100.0, 100.0), (0.0, 0.0), DISPLAY), (100.0, 148.0));
    }

    #[test]
    fn goes_above_the_text_when_there_is_no_room_below() {
        assert_eq!(place_panel(PANEL, text(100.0, 800.0), (0.0, 0.0), DISPLAY), (100.0, 592.0));
    }

    #[test]
    fn stays_on_the_display_horizontally() {
        assert_eq!(place_panel(PANEL, text(1300.0, 100.0), (0.0, 0.0), DISPLAY).0, 1020.0);
        assert_eq!(place_panel(PANEL, text(-50.0, 100.0), (0.0, 0.0), DISPLAY).0, 0.0);
    }

    #[test]
    fn goes_next_to_the_pointer_without_a_text_position() {
        assert_eq!(place_panel(PANEL, None, (500.0, 300.0), DISPLAY), (516.0, 316.0));
        assert_eq!(place_panel(PANEL, None, (1400.0, 880.0), DISPLAY), (1020.0, 700.0));
    }

    #[test]
    fn puts_the_panel_in_a_corner_of_the_usable_area() {
        let work = Rect { x: 0.0, y: 25.0, width: 1440.0, height: 800.0 }; // below the menu bar, above the Dock
        let anchor = text(100.0, 100.0);
        assert_eq!(place(PanelPosition::TopLeft, PANEL, anchor, (0.0, 0.0), work), (16.0, 41.0));
        assert_eq!(place(PanelPosition::TopRight, PANEL, anchor, (0.0, 0.0), work), (1004.0, 41.0));
        assert_eq!(place(PanelPosition::BottomLeft, PANEL, anchor, (0.0, 0.0), work), (16.0, 609.0));
        assert_eq!(place(PanelPosition::BottomRight, PANEL, anchor, (0.0, 0.0), work), (1004.0, 609.0));
    }

    #[test]
    fn follows_the_text_or_only_the_pointer() {
        assert_eq!(place(PanelPosition::Text, PANEL, text(100.0, 100.0), (500.0, 300.0), DISPLAY), (100.0, 148.0));
        assert_eq!(place(PanelPosition::Pointer, PANEL, text(100.0, 100.0), (500.0, 300.0), DISPLAY), (516.0, 316.0));
    }

    #[test]
    fn names_positions_in_kebab_case() {
        assert_eq!(serde_json::to_value(PanelPosition::BottomRight).unwrap(), serde_json::json!("bottom-right"));
        assert_eq!(serde_json::from_value::<PanelPosition>(serde_json::json!("text")).unwrap(), PanelPosition::Text);
    }

    #[test]
    fn works_on_a_second_display() {
        let second = Rect { x: 1440.0, y: -200.0, width: 1920.0, height: 1080.0 };
        assert_eq!(place_panel(PANEL, text(1500.0, -100.0), (0.0, 0.0), second), (1500.0, -52.0));
        assert!(second.contains(1500.0, -100.0));
        assert!(!DISPLAY.contains(1500.0, -100.0));
    }
}
```

- [ ] **Step 4: Settings**

Create `apps/desktop/src-tauri/src/settings.rs`:

```rust
//! The user's settings, kept in the app's settings file (tauri-plugin-store) under one key.

use serde::{Deserialize, Serialize};

use crate::placement::PanelPosition;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shortcuts {
    pub read_selection: String,
    pub pick_from_screen: String,
}

impl Default for Shortcuts {
    fn default() -> Self {
        Self { read_selection: "Alt+Space".into(), pick_from_screen: "Alt+Shift+Space".into() }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub voice: String,
    pub speed: f64,
    pub shortcuts: Shortcuts,
    /// "auto", "cpu" or "mps": the engine's --device.
    pub device: String,
    pub launch_at_login: bool,
    /// Start reading picked text right away.
    pub autoplay: bool,
    pub panel_position: PanelPosition,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            voice: "af_heart".into(),
            speed: 1.0,
            shortcuts: Shortcuts::default(),
            device: "auto".into(),
            launch_at_login: false,
            autoplay: true,
            panel_position: PanelPosition::Text,
        }
    }
}

/// The key in the settings file.
pub const KEY: &str = "settings";
/// The settings file, in the app's data folder.
pub const FILE: &str = "settings.json";

/// Settings from a stored value: missing fields (or an unreadable value) take their defaults.
pub fn from_stored(value: Option<serde_json::Value>) -> Settings {
    value.and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn has_the_documented_defaults() {
        let settings = Settings::default();
        assert_eq!(settings.voice, "af_heart");
        assert_eq!(settings.speed, 1.0);
        assert_eq!(settings.shortcuts.read_selection, "Alt+Space");
        assert_eq!(settings.shortcuts.pick_from_screen, "Alt+Shift+Space");
        assert_eq!(settings.device, "auto");
        assert!(!settings.launch_at_login);
        assert!(settings.autoplay);
        assert_eq!(settings.panel_position, PanelPosition::Text);
    }

    #[test]
    fn fills_missing_fields_with_defaults() {
        let settings = from_stored(Some(json!({ "voice": "bf_emma", "shortcuts": { "readSelection": "Alt+R" } })));
        assert_eq!(settings.voice, "bf_emma");
        assert_eq!(settings.shortcuts.read_selection, "Alt+R");
        assert_eq!(settings.shortcuts.pick_from_screen, "Alt+Shift+Space");
        assert_eq!(settings.speed, 1.0);
    }

    #[test]
    fn falls_back_to_defaults_for_nothing_or_garbage() {
        assert_eq!(from_stored(None), Settings::default());
        assert_eq!(from_stored(Some(json!("nonsense"))), Settings::default());
    }
}
```

- [ ] **Step 5: The helper**

Create `apps/desktop/src-tauri/src/helper.rs`:

```rust
//! Runs the macOS helper (adapters/macos: voisynk-mac) and reads its one line of JSON.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::placement::Rect;

/// What `voisynk-mac selection` returns.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Selection {
    pub text: String,
    pub bounds: Option<Rect>,
    pub app: String,
}

/// What `voisynk-mac capture-text` returns.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Capture {
    pub text: String,
}

/// What `voisynk-mac permissions` returns.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub accessibility: bool,
    pub screen_recording: bool,
}

/// Why a helper command didn't give a result.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HelperError {
    /// A permission is missing (exit code 2): `code` is "accessibility" or "screen-recording".
    Permission { code: String, error: String },
    Failed { error: String },
}

#[derive(Deserialize)]
struct FailureJson {
    error: String,
    code: Option<String>,
}

/// The helper: its release build if there is one, else its debug build (`swift build` in adapters/macos).
pub fn helper_path(repo: &Path) -> Option<PathBuf> {
    ["release", "debug"]
        .iter()
        .map(|config| repo.join("adapters/macos/.build").join(config).join("voisynk-mac"))
        .find(|path| path.is_file())
}

/// Turn the helper's exit code and output into its result.
pub fn parse<T: for<'de> Deserialize<'de>>(code: Option<i32>, stdout: &str) -> Result<T, HelperError> {
    let line = stdout.trim();
    if code == Some(0) {
        return serde_json::from_str(line)
            .map_err(|err| HelperError::Failed { error: format!("The macOS helper gave an unexpected answer: {err}") });
    }
    match serde_json::from_str::<FailureJson>(line) {
        Ok(FailureJson { error, code: Some(permission) }) => Err(HelperError::Permission { code: permission, error }),
        Ok(FailureJson { error, code: None }) => Err(HelperError::Failed { error }),
        Err(_) => Err(HelperError::Failed { error: format!("The macOS helper failed: {line}") }),
    }
}

/// Run `voisynk-mac <args>` and return its result.
pub fn run<T: for<'de> Deserialize<'de>>(repo: &Path, args: &[&str]) -> Result<T, HelperError> {
    let Some(path) = helper_path(repo) else {
        return Err(HelperError::Failed {
            error: "The macOS helper isn't built. Run: cd adapters/macos && swift build".into(),
        });
    };
    let output = Command::new(path)
        .args(args)
        .output()
        .map_err(|err| HelperError::Failed { error: format!("Could not run the macOS helper: {err}") })?;
    parse(output.status.code(), &String::from_utf8_lossy(&output.stdout))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_selection_with_and_without_bounds() {
        let with: Selection = parse(
            Some(0),
            r#"{"app":"Safari","bounds":{"height":4,"width":3,"x":1,"y":2},"method":"accessibility","text":"Hi"}"#,
        )
        .unwrap();
        assert_eq!(with.bounds, Some(Rect { x: 1.0, y: 2.0, width: 3.0, height: 4.0 }));
        let without: Selection = parse(Some(0), r#"{"app":"Terminal","bounds":null,"method":"copy","text":""}"#).unwrap();
        assert_eq!((without.text.as_str(), without.bounds), ("", None));
    }

    #[test]
    fn tells_a_missing_permission_from_other_failures() {
        let missing = parse::<Selection>(Some(2), r#"{"code":"accessibility","error":"Needs Accessibility."}"#);
        assert_eq!(missing, Err(HelperError::Permission { code: "accessibility".into(), error: "Needs Accessibility.".into() }));
        let failed = parse::<Selection>(Some(1), r#"{"error":"boom"}"#);
        assert_eq!(failed, Err(HelperError::Failed { error: "boom".into() }));
        assert!(matches!(parse::<Selection>(Some(1), "Segmentation fault"), Err(HelperError::Failed { .. })));
    }

    #[test]
    fn reads_permissions() {
        let permissions: Permissions = parse(Some(0), r#"{"accessibility":true,"screenRecording":false}"#).unwrap();
        assert_eq!(permissions, Permissions { accessibility: true, screen_recording: false });
    }
}
```

- [ ] **Step 6: The engine**

Create `apps/desktop/src-tauri/src/engine.rs`:

```rust
//! Runs the speech engine (adapters/speech/kokoro/server.py) for as long as the app runs.
//! It follows the engine's log for its address and readiness, restarts it once if it exits on its own, and
//! stops it with SIGTERM (then SIGKILL after 5 s) when the app quits or the device changes; if the app dies
//! without quitting, the engine notices (--exit-with) and exits by itself.

use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// After this many minutes without reading, the engine speaks a short word to stay in memory (about 0.5 s of work).
const KEEP_WARM_MINUTES: &str = "3";

/// What the windows show about the engine; emitted as "engine-status" on every change.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum EngineStatus {
    Starting,
    Ready { url: String },
    Stopped,
    Failed { error: String },
}

/// The engine's address from its start-up line ("engine on http://127.0.0.1:8787 · device …"), if this is it.
pub fn engine_url(line: &str) -> Option<String> {
    let start = line.find("engine on http://127.0.0.1:")? + "engine on ".len();
    let rest = &line[start..];
    let end = rest.find(|c: char| c.is_whitespace()).unwrap_or(rest.len());
    Some(rest[..end].to_string())
}

/// Whether this log line says the engine has warmed up and answers at full speed.
pub fn is_ready(line: &str) -> bool {
    line.contains("warm-up done")
}

/// How many of the engine's last log lines a failure shows.
const LAST_LINES: usize = 12;

struct Inner {
    child: Option<Child>,
    status: EngineStatus,
    url: Option<String>,
    /// Unexpected exits since the engine was last ready.
    restarts: u32,
    /// Bumped by every start; a watcher of an older process does nothing.
    generation: u64,
    last_lines: VecDeque<String>,
}

#[derive(Clone)]
pub struct Engine {
    app: AppHandle,
    repo: PathBuf,
    origin: String,
    inner: Arc<Mutex<Inner>>,
    /// ~/Library/Logs/Voisynk/engine.log: the engine's output, and the app's notes on what is being read.
    log: Option<Arc<Mutex<File>>>,
}

impl Engine {
    /// `origin`: the app's window origin, which the engine must allow (--allow-origin).
    pub fn new(app: AppHandle, repo: PathBuf, origin: String) -> Self {
        let inner = Inner {
            child: None,
            status: EngineStatus::Stopped,
            url: None,
            restarts: 0,
            generation: 0,
            last_lines: VecDeque::new(),
        };
        Self { app, repo, origin, inner: Arc::new(Mutex::new(inner)), log: open_log() }
    }

    /// Add `text` to the engine log, between the engine's own lines (e.g. where a new reading starts).
    pub fn note(&self, text: &str) {
        if let Some(log) = &self.log {
            let _ = writeln!(log.lock().unwrap(), "{text}");
        }
    }

    pub fn status(&self) -> EngineStatus {
        self.inner.lock().unwrap().status.clone()
    }

    fn set_status(&self, inner: &mut Inner, status: EngineStatus) {
        inner.status = status.clone();
        let _ = self.app.emit("engine-status", status);
    }

    /// Stop any running engine, then start one on `device` ("auto", "cpu" or "mps").
    pub fn start(&self, device: &str) {
        self.stop();
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        inner.url = None;
        inner.last_lines.clear();
        let Some(uv) = find_uv() else {
            self.set_status(&mut inner, EngineStatus::Failed {
                error: "Install uv to run the speech engine: https://docs.astral.sh/uv/".into(),
            });
            return;
        };
        let app_pid = std::process::id().to_string();
        let mut command = Command::new(uv);
        command
            // --exit-with: if the app crashes or is killed, the engine (about 1 GB) doesn't stay behind.
            // --keep-warm: macOS pages an idle engine out, and the next reading would wait seconds for it.
            .args(["run", "server.py", "--port", "0", "--device", device, "--allow-origin", &self.origin, "--exit-with", &app_pid])
            .args(["--keep-warm", KEEP_WARM_MINUTES])
            .current_dir(self.repo.join("adapters/speech/kokoro"))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        match command.spawn() {
            Ok(mut child) => {
                let stdout = child.stdout.take();
                let stderr = child.stderr.take();
                inner.child = Some(child);
                self.set_status(&mut inner, EngineStatus::Starting);
                let generation = inner.generation;
                drop(inner);
                let log = self.log.clone();
                if let Some(stdout) = stdout {
                    self.follow(stdout, log.clone(), generation);
                }
                if let Some(stderr) = stderr {
                    self.follow(stderr, log, generation);
                }
                self.watch(device.to_string(), generation);
            }
            Err(err) => self.set_status(&mut inner, EngineStatus::Failed { error: format!("Could not start the speech engine: {err}") }),
        }
    }

    /// Read the engine's output line by line: log it, and pick out its address and readiness.
    fn follow(&self, output: impl std::io::Read + Send + 'static, log: Option<Arc<Mutex<File>>>, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Some(log) = &log {
                    let _ = writeln!(log.lock().unwrap(), "{line}");
                }
                let mut inner = engine.inner.lock().unwrap();
                if inner.generation != generation {
                    continue;
                }
                inner.last_lines.push_back(line.clone());
                if inner.last_lines.len() > LAST_LINES {
                    inner.last_lines.pop_front();
                }
                if let Some(url) = engine_url(&line) {
                    inner.url = Some(url);
                }
                if is_ready(&line) {
                    if let Some(url) = inner.url.clone() {
                        inner.restarts = 0;
                        engine.set_status(&mut inner, EngineStatus::Ready { url });
                    }
                }
            }
        });
    }

    /// Wait for the engine to exit; an exit nobody asked for restarts it once, then counts as a failure.
    fn watch(&self, device: String, generation: u64) {
        let engine = self.clone();
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(250));
            let mut inner = engine.inner.lock().unwrap();
            if inner.generation != generation {
                return; // stopped or restarted on purpose
            }
            let exited = match inner.child.as_mut().map(|child| child.try_wait()) {
                Some(Ok(Some(_))) | Some(Err(_)) | None => true,
                Some(Ok(None)) => false,
            };
            if !exited {
                continue;
            }
            inner.child = None;
            if inner.restarts == 0 {
                inner.restarts += 1;
                drop(inner);
                engine.start(&device);
            } else {
                let lines: Vec<String> = inner.last_lines.iter().cloned().collect();
                engine.set_status(&mut inner, EngineStatus::Failed {
                    error: format!("The speech engine stopped. Its last log lines:\n{}", lines.join("\n")),
                });
            }
            return;
        });
    }

    /// Stop the engine: SIGTERM, then SIGKILL if it hasn't exited within 5 s.
    pub fn stop(&self) {
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        if let Some(mut child) = inner.child.take() {
            let _ = Command::new("kill").args(["-TERM", &child.id().to_string()]).status();
            let deadline = Instant::now() + Duration::from_secs(5);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = child.try_wait() {
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
            if let Ok(None) = child.try_wait() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        self.set_status(&mut inner, EngineStatus::Stopped);
    }
}

/// uv on the PATH, or in the places its installers use (an app started from Finder gets a short PATH).
fn find_uv() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let mut places: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    places.extend([home.join(".local/bin"), home.join(".cargo/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    places.into_iter().map(|dir| dir.join("uv")).find(|path| path.is_file())
}

/// ~/Library/Logs/Voisynk/engine.log, appended to (None if it can't be opened: logging is best effort).
fn open_log() -> Option<Arc<Mutex<File>>> {
    let dir = Path::new(&std::env::var_os("HOME")?).join("Library/Logs/Voisynk");
    fs::create_dir_all(&dir).ok()?;
    let file = OpenOptions::new().create(true).append(true).open(dir.join("engine.log")).ok()?;
    Some(Arc::new(Mutex::new(file)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_engine_address_in_its_start_up_line() {
        let line = "18:40:52 INFO    engine on http://127.0.0.1:61234 · device auto · cache /Users/x/Library/Caches/voisynk/speech";
        assert_eq!(engine_url(line), Some("http://127.0.0.1:61234".to_string()));
        assert_eq!(engine_url("18:40:57 INFO    model loaded on mps in 5.0s (imports included)"), None);
    }

    #[test]
    fn knows_when_the_engine_is_ready() {
        assert!(is_ready("18:41:06 INFO    warm-up done in 14.0s"));
        assert!(!is_ready("18:41:00 INFO    pronunciation for language 'a' ready in 2.7s"));
    }

    #[test]
    fn reports_its_status_as_tagged_json() {
        let ready = serde_json::to_value(EngineStatus::Ready { url: "http://127.0.0.1:1".into() }).unwrap();
        assert_eq!(ready, serde_json::json!({ "state": "ready", "url": "http://127.0.0.1:1" }));
        assert_eq!(serde_json::to_value(EngineStatus::Starting).unwrap(), serde_json::json!({ "state": "starting" }));
    }
}
```

- [ ] **Step 7: The app**

Create `apps/desktop/src-tauri/src/lib.rs`:

```rust
//! Voisynk's desktop app: a menu-bar app that reads text from anywhere into a floating panel.
//! The windows (React, src/) do the reading with @voisynk/core; this side runs the speech engine and the macOS
//! helper, owns the menu-bar icon, the windows, the global shortcuts and the settings.

mod engine;
mod helper;
mod placement;
mod settings;

use std::path::PathBuf;
use std::str::FromStr;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Listener, LogicalPosition, LogicalSize, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};
use tauri_plugin_store::StoreExt;

use engine::{Engine, EngineStatus};
use helper::{Capture, HelperError, Permissions, Selection};
use placement::{place, Rect};
use settings::Settings;

struct AppState {
    repo: PathBuf,
    engine: Engine,
    settings: Mutex<Settings>,
}

/// What the panel reads: emitted to it as "read".
#[derive(Clone, Serialize)]
struct ReadPayload {
    text: String,
    format: &'static str,
    /// Where the text came from, shown as "From …".
    source: String,
}

/// The repository the app runs the engine and helper from: $VOISYNK_REPO, else the one it was built from.
fn repo_dir() -> PathBuf {
    std::env::var_os("VOISYNK_REPO")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.."))
}

/// The origin of the app's windows, which the engine must allow.
fn window_origin() -> String {
    if tauri::is_dev() { "http://localhost:1420".into() } else { "tauri://localhost".into() }
}

// MARK: - windows

fn window(app: &AppHandle, label: &str) -> Option<WebviewWindow> {
    app.get_webview_window(label)
}

/// Keep a floating window on every desktop (Space) and above every other window, full-screen apps included.
#[cfg(target_os = "macos")]
fn float_everywhere(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
    let Ok(pointer) = window.ns_window() else { return };
    // SAFETY: Tauri's NSWindow, used on the main thread (window setup runs there).
    let ns_window = unsafe { &*(pointer as *const NSWindow) };
    ns_window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    ns_window.setLevel(25); // NSStatusWindowLevel: above full-screen apps
}

#[cfg(not(target_os = "macos"))]
fn float_everywhere(_window: &WebviewWindow) {}

fn create_windows(app: &AppHandle) -> tauri::Result<()> {
    let panel = WebviewWindowBuilder::new(app, "panel", WebviewUrl::App("panel.html".into()))
        .title("Voisynk")
        .inner_size(420.0, 220.0)
        .decorations(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .build()?;
    float_everywhere(&panel);
    WebviewWindowBuilder::new(app, "reader", WebviewUrl::App("reader.html".into()))
        .title("Voisynk")
        .inner_size(760.0, 640.0)
        .visible(false)
        .build()?;
    let picker = WebviewWindowBuilder::new(app, "picker", WebviewUrl::App("picker.html".into()))
        .title("Pick from screen")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .build()?;
    float_everywhere(&picker);
    WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("Voisynk Settings")
        .inner_size(520.0, 600.0)
        .resizable(false)
        .visible(false)
        .build()?;
    Ok(())
}

fn show_and_focus(app: &AppHandle, label: &str) {
    if let Some(w) = window(app, label) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The display holding point (x, y), in logical points: its whole area, and its usable area (without the menu
/// bar and Dock). The first display if none holds the point.
fn display_at(app: &AppHandle, x: f64, y: f64) -> (Rect, Rect) {
    let monitors = app.available_monitors().unwrap_or_default();
    let rects: Vec<(Rect, Rect)> = monitors
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let whole = Rect {
                x: m.position().x as f64 / scale,
                y: m.position().y as f64 / scale,
                width: m.size().width as f64 / scale,
                height: m.size().height as f64 / scale,
            };
            let work = m.work_area();
            let usable = Rect {
                x: work.position.x as f64 / scale,
                y: work.position.y as f64 / scale,
                width: work.size.width as f64 / scale,
                height: work.size.height as f64 / scale,
            };
            (whole, usable)
        })
        .collect();
    let fallback = Rect { x: 0.0, y: 0.0, width: 1440.0, height: 900.0 };
    rects
        .iter()
        .copied()
        .find(|(whole, _)| whole.contains(x, y))
        .or_else(|| rects.first().copied())
        .unwrap_or((fallback, fallback))
}

/// The mouse pointer in logical points.
fn pointer(app: &AppHandle) -> (f64, f64) {
    let Ok(position) = app.cursor_position() else { return (0.0, 0.0) };
    let monitors = app.available_monitors().unwrap_or_default();
    let scale = monitors
        .iter()
        .find(|m| {
            let (p, s) = (m.position(), m.size());
            position.x >= p.x as f64 && position.x < (p.x + s.width as i32) as f64 && position.y >= p.y as f64 && position.y < (p.y + s.height as i32) as f64
        })
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    (position.x / scale, position.y / scale)
}

/// Show the panel next to `anchor` (picked text) or next to the pointer, without taking focus from the app.
fn show_panel(app: &AppHandle, anchor: Option<Rect>) {
    let Some(panel) = window(app, "panel") else { return };
    let size = panel
        .inner_size()
        .ok()
        .zip(panel.scale_factor().ok())
        .map(|(s, scale)| (s.width as f64 / scale, s.height as f64 / scale))
        .unwrap_or((420.0, 220.0));
    let pointer = pointer(app);
    let position = app.state::<AppState>().settings.lock().unwrap().panel_position;
    let (cx, cy) = anchor.map(|a| (a.x + a.width / 2.0, a.y + a.height / 2.0)).unwrap_or(pointer);
    // Corners and "next to the pointer" use the screen the pointer is on; "next to the text" the text's screen.
    let (_, work_area) = if position == placement::PanelPosition::Text { display_at(app, cx, cy) } else { display_at(app, pointer.0, pointer.1) };
    let (x, y) = place(position, size, anchor, pointer, work_area);
    let _ = panel.set_position(LogicalPosition::new(x, y));
    let _ = panel.show();
}

/// Show the panel next to `anchor` with `text` to read, or with a short notice when there's nothing to read.
fn read_in_panel(app: &AppHandle, text: String, source: String, anchor: Option<Rect>, empty_notice: &str) {
    show_panel(app, anchor);
    if text.trim().is_empty() {
        let _ = app.emit_to("panel", "notice", empty_notice);
    } else {
        let _ = app.emit_to("panel", "read", ReadPayload { text, format: "text", source });
    }
}

/// A helper failure, shown in the panel: a missing permission offers to open System Settings.
fn report(app: &AppHandle, error: HelperError) {
    show_panel(app, None);
    let _ = app.emit_to("panel", "helper-error", error);
}

// MARK: - the three ways to read

fn read_selection(app: AppHandle) {
    thread::spawn(move || {
        let repo = app.state::<AppState>().repo.clone();
        match helper::run::<Selection>(&repo, &["selection"]) {
            Ok(selection) => read_in_panel(&app, selection.text, selection.app, selection.bounds, "Nothing selected"),
            Err(error) => report(&app, error),
        }
    });
}

fn pick_from_screen(app: &AppHandle) {
    let Some(picker) = window(app, "picker") else { return };
    let (px, py) = pointer(app);
    let (display, _) = display_at(app, px, py);
    let _ = picker.set_position(LogicalPosition::new(display.x, display.y));
    let _ = picker.set_size(LogicalSize::new(display.width, display.height));
    let _ = picker.show();
    let _ = picker.set_focus();
}

fn read_clipboard(app: &AppHandle) {
    let text = app.clipboard().read_text().unwrap_or_default();
    read_in_panel(app, text, "Clipboard".into(), None, "The clipboard has no text");
}

fn on_shortcut(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() != ShortcutState::Pressed {
        return;
    }
    let keys = app.state::<AppState>().settings.lock().unwrap().shortcuts.clone();
    if Shortcut::from_str(&keys.read_selection).ok().as_ref() == Some(shortcut) {
        read_selection(app.clone());
    } else if Shortcut::from_str(&keys.pick_from_screen).ok().as_ref() == Some(shortcut) {
        pick_from_screen(app);
    }
}

// MARK: - commands for the windows

#[tauri::command]
fn engine_status(state: State<AppState>) -> EngineStatus {
    state.engine.status()
}

#[tauri::command]
fn restart_engine(state: State<AppState>) {
    let device = state.settings.lock().unwrap().device.clone();
    state.engine.start(&device);
}

/// A note from a window for the engine log, such as the header of a new reading.
#[tauri::command]
fn log_note(state: State<AppState>, text: String) {
    state.engine.note(&text);
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

/// Save `next`, applying what changed: shortcuts are re-registered (a key that can't be registered keeps the
/// old one and returns an error), a new device restarts the engine, and launch at login is turned on or off.
#[tauri::command]
fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Result<Settings, String> {
    let previous = state.settings.lock().unwrap().clone();
    let mut saved = next.clone();
    let mut problem = None;
    for (old, new, slot) in [
        (&previous.shortcuts.read_selection, &next.shortcuts.read_selection, 0),
        (&previous.shortcuts.pick_from_screen, &next.shortcuts.pick_from_screen, 1),
    ] {
        if old == new {
            continue;
        }
        let shortcuts = app.global_shortcut();
        let registered = Shortcut::from_str(new)
            .map_err(|err| err.to_string())
            .and_then(|key| shortcuts.register(key).map_err(|err| err.to_string()));
        match registered {
            Ok(()) => {
                if let Ok(key) = Shortcut::from_str(old) {
                    let _ = shortcuts.unregister(key);
                }
            }
            Err(err) => {
                problem = Some(format!("Couldn't use {new} as a shortcut: {err}"));
                if slot == 0 { saved.shortcuts.read_selection = old.clone() } else { saved.shortcuts.pick_from_screen = old.clone() }
            }
        }
    }
    if previous.launch_at_login != next.launch_at_login {
        let autostart = app.autolaunch();
        let result = if next.launch_at_login { autostart.enable() } else { autostart.disable() };
        if let Err(err) = result {
            problem = Some(format!("Couldn't change launch at login: {err}"));
            saved.launch_at_login = previous.launch_at_login;
        }
    }
    *state.settings.lock().unwrap() = saved.clone();
    save_settings(&app, &saved);
    if previous.device != saved.device {
        state.engine.start(&saved.device);
    }
    let _ = app.emit("settings-changed", saved.clone());
    match problem {
        Some(message) => Err(message),
        None => Ok(saved),
    }
}

#[tauri::command]
fn permissions(state: State<AppState>) -> Result<Permissions, HelperError> {
    helper::run::<Permissions>(&state.repo, &["permissions"])
}

/// Open System Settings at the pane for `code` ("accessibility" or "screen-recording").
#[tauri::command]
fn open_permission_settings(code: String) {
    let pane = if code == "screen-recording" { "Privacy_ScreenCapture" } else { "Privacy_Accessibility" };
    let url = format!("x-apple.systempreferences:com.apple.preference.security?{pane}");
    let _ = std::process::Command::new("open").arg(url).status();
}

/// The picker's answer: a box in the picker window's points, or None when it was cancelled.
#[tauri::command]
fn picker_done(app: AppHandle, rect: Option<Rect>) {
    let Some(picker) = window(&app, "picker") else { return };
    let origin = picker
        .outer_position()
        .ok()
        .zip(picker.scale_factor().ok())
        .map(|(p, scale)| (p.x as f64 / scale, p.y as f64 / scale))
        .unwrap_or((0.0, 0.0));
    let _ = picker.hide();
    let Some(rect) = rect else { return };
    let area = Rect { x: origin.0 + rect.x, y: origin.1 + rect.y, width: rect.width, height: rect.height };
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(150)); // let the overlay leave the screen before capturing it
        let repo = app.state::<AppState>().repo.clone();
        let arg = format!("{},{},{},{}", area.x, area.y, area.width, area.height);
        match helper::run::<Capture>(&repo, &["capture-text", "--rect", &arg]) {
            Ok(capture) => read_in_panel(&app, capture.text, "Screen".into(), Some(area), "No text found"),
            Err(error) => report(&app, error),
        }
    });
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|err| format!("Couldn't read {path}: {err}"))
}

// MARK: - start-up

fn load_settings(app: &AppHandle) -> Settings {
    let stored = app.store(settings::FILE).ok().and_then(|store| store.get(settings::KEY));
    settings::from_stored(stored)
}

fn save_settings(app: &AppHandle, settings: &Settings) {
    if let Ok(store) = app.store(settings::FILE) {
        store.set(settings::KEY, serde_json::to_value(settings).unwrap_or_default());
        let _ = store.save();
    }
}

fn engine_label(status: &EngineStatus) -> String {
    match status {
        EngineStatus::Starting => "Engine: starting…".into(),
        EngineStatus::Ready { .. } => "Engine: ready".into(),
        EngineStatus::Stopped => "Engine: stopped".into(),
        EngineStatus::Failed { .. } => "Engine: failed (see Settings)".into(),
    }
}

fn create_tray(app: &AppHandle, keys: &settings::Shortcuts) -> tauri::Result<()> {
    let read = MenuItem::with_id(app, "read-selection", "Read selection", true, Some(keys.read_selection.as_str()))?;
    let pick = MenuItem::with_id(app, "pick-from-screen", "Pick from screen", true, Some(keys.pick_from_screen.as_str()))?;
    let clipboard = MenuItem::with_id(app, "read-clipboard", "Read clipboard", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open-reader", "Open Voisynk window…", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "open-settings", "Settings…", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "engine", "Engine: starting…", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Voisynk", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&read, &pick, &clipboard, &separator()?, &open, &settings, &separator()?, &status, &quit])?;

    let status_item = status.clone();
    app.listen_any("engine-status", move |event| {
        if let Ok(status) = serde_json::from_str::<serde_json::Value>(event.payload()) {
            let label = match status["state"].as_str() {
                Some("ready") => engine_label(&EngineStatus::Ready { url: String::new() }),
                Some("stopped") => engine_label(&EngineStatus::Stopped),
                Some("failed") => engine_label(&EngineStatus::Failed { error: String::new() }),
                _ => engine_label(&EngineStatus::Starting),
            };
            let _ = status_item.set_text(label);
        }
    });

    TrayIconBuilder::with_id("voisynk")
        .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .icon_as_template(true)
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "read-selection" => read_selection(app.clone()),
            "pick-from-screen" => pick_from_screen(app),
            "read-clipboard" => read_clipboard(app),
            "open-reader" => show_and_focus(app, "reader"),
            "open-settings" => show_and_focus(app, "settings"),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(on_shortcut).build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            engine_status,
            restart_engine,
            log_note,
            get_settings,
            update_settings,
            permissions,
            open_permission_settings,
            picker_done,
            read_text_file,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory); // menu bar only: no Dock icon

            let handle = app.handle().clone();
            let settings = load_settings(&handle);
            let engine = Engine::new(handle.clone(), repo_dir(), window_origin());
            app.manage(AppState { repo: repo_dir(), engine: engine.clone(), settings: Mutex::new(settings.clone()) });

            create_windows(&handle)?;
            create_tray(&handle, &settings.shortcuts)?;
            for key in [&settings.shortcuts.read_selection, &settings.shortcuts.pick_from_screen] {
                if let Ok(shortcut) = Shortcut::from_str(key) {
                    if let Err(err) = handle.global_shortcut().register(shortcut) {
                        eprintln!("Voisynk: couldn't register the shortcut {key}: {err}");
                    }
                }
            }
            engine.start(&settings.device);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing a window hides it: the app keeps running in the menu bar.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Voisynk")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<AppState>().engine.stop();
            }
        });
}
```

Create `apps/desktop/src-tauri/src/main.rs`:

```rust
// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    voisynk_desktop_lib::run()
}
```

- [ ] **Step 8: Ignore the build output**

In `.gitignore`:

Replace:

```
.build/
```

with:

```
.build/
apps/desktop/src-tauri/target/
apps/desktop/src-tauri/gen/
apps/desktop/dist/
```

- [ ] **Step 9: Build and run the tests**

The first build downloads the crates (it needs the internet) and takes a few minutes.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep -E 'test result|^error|^warning')
```

Expected: `test result: ok. 17 passed; 0 failed` (and a `0 passed` line for the binary), with no `error` or `warning` lines.

- [ ] **Step 10: Commit**

```bash
git status --short
git add .gitignore apps/desktop/src-tauri
git commit -m "desktop: the app's backbone: menu bar, windows, shortcuts, settings, engine and helper"
```

Expected before the commit: `git status` shows no `target/` or `gen/`; `Cargo.lock` is included.

---

### Task 8: The reading view, the panel and the reader window

The React side starts with what reading needs, and the two windows that read:
- **`useReading`:** one window's reading: a Core `Reader` over the engine (`@voisynk/browser`), following the engine's status and the settings. It autoplays when the setting is on, shows text opened while the engine starts at once (and reads it as soon as the engine is ready), pauses when another window starts reading, and marks each new reading in the engine log.
- **`ReadingView`:** the text with CSS Custom Highlights (the word over its sentence), click-to-seek, auto-scroll, the controls, and the waiting cue: a ring turning around the play button, with words only after 3 s ("Getting the voice ready…" / "Almost ready…") or for a problem.
- **`logbook.ts`:** the lines the app adds to the engine log: a header per reading, a note per voice change.
- **The panel** shows what the backbone picked; **the reader window** reads pasted text or a `.txt`/`.md` file.

Each window is its own page. Vite builds the panel and the reader now; Task 9 adds the other two.

**Files:**
- Create: `apps/desktop/{package.json,tsconfig.json,vite.config.ts,panel.html,reader.html}`, `apps/desktop/src/{tauri.ts,app.css}`, `apps/desktop/src/reading/{text,logbook,useReading}.ts`, `apps/desktop/src/reading/ReadingView.tsx`, `apps/desktop/src/panel/{main,Panel}.tsx`, `apps/desktop/src/reader/{main,ReaderWindow}.tsx`
- Test: `apps/desktop/src/reading/text.test.ts`, `apps/desktop/src/reading/logbook.test.ts`
- Modify: `package.json`

- [ ] **Step 1: The workspace**

Create `apps/desktop/package.json`:

```json
{
  "name": "@voisynk/desktop",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "tauri": "tauri",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@tauri-apps/api": "^2.12.4",
    "@tauri-apps/plugin-dialog": "^2.8.3",
    "@voisynk/browser": "*",
    "@voisynk/core": "*",
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2.12.3",
    "@types/react": "^19.3.0",
    "@types/react-dom": "^19.3.0",
    "@vitejs/plugin-react": "^6.1.2",
    "typescript": "^7.0.2",
    "vite": "^8.3.2",
    "vitest": "^5.0.3"
  }
}
```

Create `apps/desktop/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client"],
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src", "vite.config.ts"]
}
```

Create `apps/desktop/vite.config.ts`:

```ts
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One page per window. Tauri loads them from the dev server (port 1420) or from dist/.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    rollupOptions: {
      input: {
        panel: resolve(import.meta.dirname, "panel.html"),
        reader: resolve(import.meta.dirname, "reader.html"),
      },
    },
  },
});
```

In the root `package.json`:

Replace:

```json
    "interfaces/browser",
    "experiments/day3-timing/web"
```

with:

```json
    "interfaces/browser",
    "apps/desktop",
    "experiments/day3-timing/web"
```

```bash
npm install --offline --no-audit --no-fund || npm install --no-audit --no-fund
```

Expected: it finishes without errors. (`--offline` works when the Tauri and React packages are already in npm's cache; otherwise the second command fetches them.)

- [ ] **Step 2: Write the failing tests**

Create `apps/desktop/src/reading/text.test.ts` (where a click lands):

```ts
import { describe, expect, it } from "vitest";
import { clickedOffset, wordAround } from "./text";

describe("wordAround", () => {
  it("finds the word around an offset", () => {
    expect(wordAround("Hello big world", 7)).toEqual({ start: 6, end: 9 });
    expect(wordAround("Hello big world", 0)).toEqual({ start: 0, end: 5 });
  });

  it("finds nothing on a space or past the end", () => {
    expect(wordAround("Hello world", 5)).toBeNull();
    expect(wordAround("Hello", 9)).toBeNull();
  });
});

describe("clickedOffset", () => {
  it("steps back from the space after a word onto the word", () => {
    expect(clickedOffset("Hello world", 5)).toBe(4);
    expect(clickedOffset("Hello", 5)).toBe(4);
  });

  it("keeps an offset inside a word, and at the very start", () => {
    expect(clickedOffset("Hello world", 7)).toBe(7);
    expect(clickedOffset(" Hello", 0)).toBe(0);
  });
});
```

Create `apps/desktop/src/reading/logbook.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { readingHeader, voiceChange } from "./logbook";

const at = new Date(2026, 9, 23, 11, 5, 2);

describe("readingHeader", () => {
  it("marks a new reading with the time, where it came from, the voice, its length and how it starts", () => {
    const text = "The three steps of perception are\nsensation, organisation and interpretation, in that order.";
    expect(readingHeader(at, "Safari", "Heart", text)).toBe(
      "\n── 11:05:02 · New reading from Safari · Heart · 92 characters ──\n" +
        '   "The three steps of perception are sensation, organisation and interpre…"',
    );
  });

  it("names the clipboard and the screen as places, and counts with separators", () => {
    expect(readingHeader(at, "Clipboard", "Heart", "Hi.")).toContain("New reading from the clipboard ·");
    expect(readingHeader(at, "Screen", "Heart", "Hi.")).toContain("New reading from the screen ·");
    expect(readingHeader(at, "Safari", "Heart", "a".repeat(1240))).toContain("· 1,240 characters ──");
  });
});

describe("voiceChange", () => {
  it("says the same text goes on in another voice", () => {
    expect(voiceChange(at, "Bella")).toBe("── 11:05:02 · Same text, now in the voice Bella ──");
  });
});
```

- [ ] **Step 3: Run them to see them fail**

```bash
npm test -w apps/desktop
```

Expected: FAIL, with `Error: Cannot find module './text'` and `Error: Cannot find module './logbook'`.

- [ ] **Step 4: Make them pass**

Create `apps/desktop/src/reading/text.ts`:

```ts
import type { Range as TextRange } from "@voisynk/core";

/** The word (a run of non-spaces) around `offset` in `text`, or null on a space. */
export function wordAround(text: string, offset: number): TextRange | null {
  if (!/\S/.test(text[offset] ?? "")) return null;
  let start = offset;
  let end = offset;
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  while (end < text.length && /\S/.test(text[end])) end++;
  return { start, end };
}

/** Where a click lands: a caret just after a word (a click on its last letter's right half) steps back onto it. */
export function clickedOffset(text: string, caret: number): number {
  return caret > 0 && !/\S/.test(text[caret] ?? "") ? caret - 1 : caret;
}
```

Create `apps/desktop/src/reading/logbook.ts`:

```ts
// Lines the app adds to the engine log (~/Library/Logs/Voisynk/engine.log), so each reading is easy to find among
// the engine's own lines: a header where a reading starts, and a note when the voice changes.

/** How much of a reading its header quotes. */
const QUOTE_LENGTH = 70;

function clock(now: Date): string {
  return [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

/** "from Safari", or "from the clipboard" / "from the screen" for the panel's two non-app sources. */
function from(source: string): string {
  if (source === "Clipboard") return "from the clipboard";
  if (source === "Screen") return "from the screen";
  return `from ${source}`;
}

/** The header of a new reading: a blank line, then when, from where, in which voice, how long and how it starts. */
export function readingHeader(now: Date, source: string, voice: string, text: string): string {
  const flat = text.split(/\s+/).filter(Boolean).join(" ");
  const start = flat.length > QUOTE_LENGTH ? `${flat.slice(0, QUOTE_LENGTH)}…` : flat;
  const length = text.length.toLocaleString("en-US");
  return `\n── ${clock(now)} · New reading ${from(source)} · ${voice} · ${length} characters ──\n   "${start}"`;
}

/** The note when the voice changes: the same text is read again, from the same place. */
export function voiceChange(now: Date, voice: string): string {
  return `── ${clock(now)} · Same text, now in the voice ${voice} ──`;
}
```

```bash
npm test -w apps/desktop
```

Expected: `Tests  7 passed (7)`.

- [ ] **Step 5: The app's commands and styles**

Create `apps/desktop/src/tauri.ts` (the backbone's commands and events, typed):

```ts
// The app's side of the window ↔ app boundary: typed wrappers for the commands and events in src-tauri/src/lib.rs.
import { invoke } from "@tauri-apps/api/core";

export type EngineStatus =
  | { state: "starting" }
  | { state: "ready"; url: string }
  | { state: "stopped" }
  | { state: "failed"; error: string };

export interface Shortcuts {
  readSelection: string;
  pickFromScreen: string;
}

/** Where the panel goes: next to the picked text, next to the pointer, or a corner of the screen. */
export type PanelPosition = "text" | "pointer" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface Settings {
  voice: string;
  speed: number;
  shortcuts: Shortcuts;
  /** The engine's --device. */
  device: "auto" | "cpu" | "mps";
  launchAtLogin: boolean;
  /** Start reading as soon as text is picked or opened. */
  autoplay: boolean;
  panelPosition: PanelPosition;
}

export interface Permissions {
  accessibility: boolean;
  screenRecording: boolean;
}

/** Why the macOS helper gave no result: a missing permission (code "accessibility" or "screen-recording"), or a failure. */
export type HelperError = { kind: "permission"; code: string; error: string } | { kind: "failed"; error: string };

/** Text for the panel to read ("read" event). */
export interface ReadPayload {
  text: string;
  format: "text" | "markdown";
  source: string;
}

/** A box in points. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const commands = {
  engineStatus: () => invoke<EngineStatus>("engine_status"),
  restartEngine: () => invoke<void>("restart_engine"),
  logNote: (text: string) => invoke<void>("log_note", { text }),
  getSettings: () => invoke<Settings>("get_settings"),
  /** Rejects with a message when a change couldn't be applied; "settings-changed" then carries what was saved. */
  updateSettings: (next: Settings) => invoke<Settings>("update_settings", { next }),
  permissions: () => invoke<Permissions>("permissions"),
  openPermissionSettings: (code: string) => invoke<void>("open_permission_settings", { code }),
  pickerDone: (rect: Rect | null) => invoke<void>("picker_done", { rect }),
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
};

/** A readable message for anything thrown, including the helper's and commands' error objects. */
export function message(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "error" in err && typeof err.error === "string") return err.error;
  return String(err);
}
```

Create `apps/desktop/src/app.css` (light and dark):

```css
:root {
  --bg: #ffffff;
  --bg-soft: #f1f3f5;
  --border: #dee2e6;
  --text: #1d1d1f;
  --text-soft: #6c757d;
  --problem: #c92a2a;
  --word: #ffe066;
  --word-text: #1d1d1f;
  --sentence: #f1f3f5;
  --accent: #339af0;
  color-scheme: light dark;
  font-family: -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #1d1d1f;
    --bg-soft: #2c2c2e;
    --border: #3a3a3c;
    --text: #f5f5f7;
    --text-soft: #a1a1a6;
    --problem: #ff6b6b;
    --sentence: #2f3640;
    --accent: #74c0fc;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); }
button, select, textarea { font: inherit; color: inherit; }
button { background: var(--bg-soft); border: 1px solid var(--border); border-radius: 6px; padding: 3px 9px; cursor: pointer; }
select { background: var(--bg-soft); border: 1px solid var(--border); border-radius: 6px; padding: 2px 6px; }

/* The reading view */
.reading-text { font-size: 17px; line-height: 1.6; white-space: pre-wrap; overflow-y: auto; cursor: pointer; }
::highlight(sentence) { background-color: var(--sentence); }
::highlight(word) { background-color: var(--word); color: var(--word-text); }
.reading-status { margin: 8px 0 0; font-size: 13px; color: var(--text-soft); display: flex; gap: 8px; align-items: center; white-space: pre-wrap; animation: fade-in 0.4s ease-out; }
.reading-status.problem { color: var(--problem); }
.reading-controls { display: flex; gap: 6px; align-items: center; margin-top: 10px; flex-wrap: wrap; }
/* Play is round, so a turning ring can sit around it while speech is on its way. */
.reading-controls .play { position: relative; width: 32px; height: 32px; padding: 0; border-radius: 50%; }
.reading-controls .play.waiting::after {
  content: ""; position: absolute; inset: -4px; border-radius: 50%;
  border: 2px solid transparent; border-top-color: var(--accent); border-right-color: var(--accent);
  animation: turn 0.9s linear infinite;
}
@keyframes turn { to { transform: rotate(360deg); } }
@keyframes fade-in { from { opacity: 0; } }

/* The floating panel */
body.panel { background: transparent; }
.panel-box { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 10px 12px 12px; margin: 0; }
.panel-header { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--text-soft); margin-bottom: 6px; cursor: grab; }
.panel-header button { border: none; background: none; padding: 0 2px; font-size: 14px; }
.panel-notice { font-size: 14px; }

/* The reader window */
.reader-page { padding: 16px 20px; }
.reader-page textarea { width: 100%; min-height: 110px; background: var(--bg-soft); border: 1px solid var(--border); border-radius: 8px; padding: 8px; }
.reader-actions { display: flex; gap: 8px; align-items: center; margin: 8px 0 16px; }
.reader-page .reading { border-top: 1px solid var(--border); padding-top: 14px; }

/* The picker overlay */
body.picker { background: transparent; }
.picker-surface { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.18); cursor: crosshair; }
.picker-hint { position: fixed; top: 24px; left: 50%; transform: translateX(-50%); background: rgba(0, 0, 0, 0.7); color: #fff; padding: 6px 12px; border-radius: 8px; font-size: 13px; pointer-events: none; }
.picker-box { position: fixed; border: 2px solid #4dabf7; background: rgba(77, 171, 247, 0.12); pointer-events: none; }

/* Settings */
.settings-page { padding: 18px 22px; font-size: 14px; }
.settings-page h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-soft); margin: 18px 0 8px; }
.settings-row { display: flex; justify-content: space-between; align-items: center; margin: 8px 0; gap: 12px; }
.settings-problem { color: var(--problem); font-size: 13px; }
```

- [ ] **Step 6: The reading**

Create `apps/desktop/src/reading/useReading.ts`:

```ts
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createHtmlAudio, createHttpEngine, voiceLabel } from "@voisynk/browser";
import {
  createReader,
  createSpeechDocument,
  type Reader,
  type ReaderState,
  type SourceFormat,
  type SpeechEngine,
} from "@voisynk/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { commands, message, type EngineStatus, type Settings } from "../tauri";
import { readingHeader, voiceChange } from "./logbook";

/** Text to read, how to read it, and where it came from (an app's name, "Clipboard", "Screen", …). */
interface Choice {
  text: string;
  format: SourceFormat;
  source: string;
}

export interface Reading {
  reader: Reader;
  state: ReaderState;
  engine: EngineStatus;
  settings: Settings | null;
  voices: string[];
  /** A problem with the text itself (e.g. "Nothing to read."), shown in the status line. */
  error: string | null;
  /** Text opened while the engine starts: shown at once, read as soon as the engine is ready. */
  pending: string | null;
  /** Read `text` (from `source`, for the log) from the start: now if the engine is ready, else as soon as it is. */
  open(text: string, format: SourceFormat, source: string): void;
  setVoice(voice: string): void;
  setSpeed(speed: number): void;
}

/**
 * One window's reading: a Reader over the local speech engine, following the engine's status and the user's
 * settings. Starting to read here pauses every other window (one reading at a time).
 */
export function useReading(): Reading {
  const reader = useMemo(() => createReader(createHtmlAudio(new Audio())), []);
  const [state, setState] = useState(reader.getState());
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [voices, setVoices] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  /** What the Reader holds (a voice change speaks it again), and what waits for the engine. */
  const opened = useRef<Choice | null>(null);
  const waiting = useRef<Choice | null>(null);
  const label = getCurrentWindow().label;
  const autoplay = useRef(true);
  autoplay.current = settings?.autoplay ?? true;

  const client: SpeechEngine | null = useMemo(
    () => (engine.state === "ready" ? createHttpEngine(`${engine.url}/api`) : null),
    [engine],
  );

  useEffect(() => reader.subscribe(setState), [reader]);

  useEffect(() => {
    let live = true;
    void commands.engineStatus().then((status) => live && setEngine(status));
    void commands.getSettings().then((saved) => live && setSettings(saved));
    const stops = [
      listen<EngineStatus>("engine-status", (event) => setEngine(event.payload)),
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
      listen<string>("reading-started", (event) => {
        if (event.payload !== label) reader.pause();
      }),
    ];
    return () => {
      live = false;
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, [reader, label]);

  useEffect(() => {
    if (settings) reader.setSpeed(settings.speed);
  }, [reader, settings?.speed]);

  const speak = useCallback(
    (choice: Choice, voice: string, keepPlace: boolean) => {
      if (!client) return;
      setError(null);
      setPending(null);
      let speech;
      try {
        speech = createSpeechDocument(client, choice.text, { voice, format: choice.format });
      } catch (err) {
        setError(message(err)); // "Nothing to read."
        return;
      }
      opened.current = choice;
      // Mark the engine log, so this reading's lines are easy to find.
      const note = keepPlace ? voiceChange(new Date(), voiceLabel(voice)) : readingHeader(new Date(), choice.source, voiceLabel(voice), choice.text);
      void commands.logNote(note).catch(() => {});
      if (keepPlace) {
        void reader.replace(speech);
      } else {
        void reader.load(speech).then(() => {
          // Autoplay, unless something newer took over or the user already pressed play.
          const now = reader.getState();
          if (autoplay.current && now.document === speech && now.status === "stopped") reader.play();
        });
      }
      void emit("reading-started", label);
    },
    [client, reader, label],
  );

  useEffect(() => {
    if (!client) return;
    void client.voices().then(setVoices, (err) => setError(message(err)));
    const pending = waiting.current;
    if (pending && settings) {
      waiting.current = null;
      speak(pending, settings.voice, false);
    }
  }, [client, settings, speak]);

  const save = useCallback(
    (changes: Partial<Settings>) => {
      if (settings) void commands.updateSettings({ ...settings, ...changes }).catch(() => {});
    },
    [settings],
  );

  return {
    reader,
    state,
    engine,
    settings,
    voices,
    error,
    pending,
    open(text, format, source) {
      const choice = { text, format, source };
      if (client && settings) speak(choice, settings.voice, false);
      else {
        // Shown at once, with the ring on play; read as soon as the engine is ready.
        reader.unload();
        waiting.current = choice;
        opened.current = null;
        setError(null);
        setPending(text);
      }
    },
    setVoice(voice) {
      save({ voice });
      if (opened.current) speak(opened.current, voice, true);
    },
    setSpeed(speed) {
      reader.setSpeed(speed);
      save({ speed });
    },
  };
}
```

Create `apps/desktop/src/reading/ReadingView.tsx`:

```tsx
import { voiceLabel } from "@voisynk/browser";
import { spokenOffsetOf, type Range as TextRange } from "@voisynk/core";
import { useEffect, useRef, useState } from "react";
import { commands } from "../tauri";
import { clickedOffset, wordAround } from "./text";
import type { Reading } from "./useReading";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
/** A wait shows only the ring on play; words join it after this long. */
const SLOW_AFTER_MS = 3000;

// The current word and sentence, drawn over the text node without changing it. The word is painted over the
// sentence: overlapping highlights otherwise stack in registration order.
const wordMark = new Highlight();
const sentenceMark = new Highlight();
wordMark.priority = 1;
CSS.highlights.set("word", wordMark);
CSS.highlights.set("sentence", sentenceMark);

/** Highlight `range` of the text node in `box`, or nothing. Never throws (it runs while rendering). */
function mark(highlight: Highlight, box: HTMLElement | null, range: TextRange | null): DOMRect | null {
  highlight.clear();
  const node = box?.firstChild;
  if (!range || !(node instanceof Text) || range.end > node.length) return null;
  const dom = new Range();
  dom.setStart(node, range.start);
  dom.setEnd(node, range.end);
  highlight.add(dom);
  return dom.getBoundingClientRect();
}

/** The status line: problems (the engine first, then the text, then the Reader), else a word on a slow wait. */
function statusLine(reading: Reading, slow: boolean): string | null {
  const { engine, state, error } = reading;
  if (engine.state === "stopped") return "The speech engine is stopped.";
  if (engine.state === "failed") return engine.error;
  if (error) return error;
  if (state.error) return state.error;
  if (slow) return engine.state === "starting" ? "Getting the voice ready…" : "Almost ready…";
  return null;
}

/** Whether `waiting` has held for `ms` without a break. */
function useSlow(waiting: boolean, ms: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [waiting, ms]);
  return slow;
}

/** The text being read, with the moving highlight, click-to-seek, the controls and a status line. */
export function ReadingView({ reading, maxTextHeight }: { reading: Reading; maxTextHeight?: number }) {
  const { reader, state, settings, voices, engine } = reading;
  const textBox = useRef<HTMLDivElement>(null);
  const [clicked, setClicked] = useState<TextRange | null>(null);
  const source = state.document?.speakable.source ?? reading.pending ?? "";
  // Speech is on its way: the engine is starting with text to read, the first words are being made, or the
  // reading moved ahead of what's ready.
  const startingUp = engine.state === "starting" && reading.pending !== null;
  const waiting = startingUp || state.status === "loading" || state.status === "buffering";
  const slow = useSlow(waiting, SLOW_AFTER_MS);

  useEffect(() => setClicked(null), [state.document]);
  useEffect(() => {
    if (state.currentWord) setClicked(null);
    // A clicked word shows as the current word while its audio is on its way, so the click visibly landed.
    const word = mark(wordMark, textBox.current, state.currentWord?.source ?? (state.status === "buffering" ? clicked : null));
    mark(sentenceMark, textBox.current, state.currentSentence?.source ?? null);
    // Keep the current word in view.
    const box = textBox.current;
    if (word && box) {
      const visible = box.getBoundingClientRect();
      if (word.top < visible.top || word.bottom > visible.bottom) box.scrollTop += word.top - visible.top - visible.height / 3;
    }
  }, [state, clicked]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || target.closest("select, input, textarea")) return;
      if (event.key === " " && !target.closest("button")) {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        reader.previousSentence();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        reader.nextSentence();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function togglePlay() {
    const status = reader.getState().status;
    if (status === "playing" || status === "buffering") reader.pause();
    else reader.play();
  }

  function onTextClick(event: React.MouseEvent) {
    if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
    const document_ = reader.getState().document;
    if (!document_ || reader.getState().status === "loading") return;
    const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
    if (!caret || caret.offsetNode !== textBox.current?.firstChild) return;
    const at = clickedOffset(document_.speakable.source, caret.offset);
    const word = wordAround(document_.speakable.source, at);
    setClicked(word);
    // From the clicked word's start: seekTo lands on the first word at or after the offset.
    reader.seekTo(spokenOffsetOf(document_.speakable, word?.start ?? at));
    const status = reader.getState().status;
    if (status !== "playing" && status !== "buffering") reader.play(); // clicking a word means "read from here"
  }

  const status = statusLine(reading, slow);
  const playing = state.status === "playing" || state.status === "buffering";
  const engineDown = engine.state === "failed" || engine.state === "stopped";
  const problem = engineDown || reading.error !== null || state.error !== null;
  return (
    <div className="reading">
      <div className="reading-text" ref={textBox} style={{ maxHeight: maxTextHeight }} onClick={onTextClick}>
        {source}
      </div>
      {status && (
        <p className={`reading-status${problem ? " problem" : ""}`}>
          {status}
          {engineDown && (
            <button type="button" onClick={() => void commands.restartEngine()}>
              Restart engine
            </button>
          )}
        </p>
      )}
      <div className="reading-controls">
        <button type="button" title="Previous sentence (←)" onClick={() => reader.previousSentence()}>
          ⏮
        </button>
        <button type="button" title="Play / pause (Space)" className={`play${waiting ? " waiting" : ""}`} onClick={togglePlay}>
          {playing ? "⏸" : "▶"}
        </button>
        <button type="button" title="Next sentence (→)" onClick={() => reader.nextSentence()}>
          ⏭
        </button>
        <button type="button" title="Stop" onClick={() => reader.stop()}>
          ⏹
        </button>
        <select aria-label="Speed" value={state.speed} onChange={(e) => reading.setSpeed(Number(e.target.value))}>
          {SPEEDS.map((speed) => (
            <option key={speed} value={speed}>
              {speed}×
            </option>
          ))}
        </select>
        <select aria-label="Voice" value={settings?.voice ?? ""} onChange={(e) => reading.setVoice(e.target.value)}>
          {voices.map((voice) => (
            <option key={voice} value={voice}>
              {voiceLabel(voice)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
```

- [ ] **Step 7: The panel**

Create `apps/desktop/panel.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Voisynk</title>
    <link rel="stylesheet" href="/src/app.css" />
  </head>
  <body class="panel">
    <div id="root"></div>
    <script type="module" src="/src/panel/main.tsx"></script>
  </body>
</html>
```

Create `apps/desktop/src/panel/main.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import { Panel } from "./Panel";

createRoot(document.getElementById("root")!).render(<Panel />);
```

Create `apps/desktop/src/panel/Panel.tsx`:

```tsx
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, type HelperError, type ReadPayload } from "../tauri";

const WIDTH = 420;
const MAX_HEIGHT = 480;

/** The floating panel: reads what was picked in another app, next to it. */
export function Panel() {
  const reading = useReading();
  const [source, setSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<HelperError | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const panel = getCurrentWindow();

  function close() {
    reading.reader.pause();
    void panel.hide();
  }

  useEffect(() => {
    const stops = [
      listen<ReadPayload>("read", (event) => {
        setNotice(null);
        setProblem(null);
        setSource(event.payload.source);
        reading.open(event.payload.text, event.payload.format, event.payload.source);
      }),
      listen<string>("notice", (event) => {
        setProblem(null);
        setNotice(event.payload);
      }),
      listen<HelperError>("helper-error", (event) => {
        setNotice(null);
        setProblem(event.payload);
      }),
    ];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, [reading.open]);

  // A notice ("Nothing selected") shows for 2 s, then the panel goes away unless something is being read.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      setNotice(null);
      if (!reading.reader.getState().document) void panel.hide();
    }, 2000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // The window follows the panel's height (up to MAX_HEIGHT; the text scrolls inside).
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => {
      void panel.setSize(new LogicalSize(WIDTH, Math.min(Math.ceil(entry.contentRect.height) + 26, MAX_HEIGHT)));
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="panel-box" ref={box}>
      <div className="panel-header" data-tauri-drag-region>
        <span data-tauri-drag-region>{source ? `From ${source}` : "Voisynk"}</span>
        <button type="button" title="Close (Esc)" onClick={close}>
          ✕
        </button>
      </div>
      {notice && <p className="panel-notice">{notice}</p>}
      {problem && (
        <p className="panel-notice reading-status problem">
          {problem.error}
          {problem.kind === "permission" && (
            <button type="button" onClick={() => void commands.openPermissionSettings(problem.code)}>
              Open Settings
            </button>
          )}
        </p>
      )}
      {!notice && !problem && <ReadingView reading={reading} maxTextHeight={MAX_HEIGHT - 140} />}
    </div>
  );
}
```

- [ ] **Step 8: The reader window**

Create `apps/desktop/reader.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Voisynk</title>
    <link rel="stylesheet" href="/src/app.css" />
  </head>
  <body class="reader">
    <div id="root"></div>
    <script type="module" src="/src/reader/main.tsx"></script>
  </body>
</html>
```

Create `apps/desktop/src/reader/main.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import { ReaderWindow } from "./ReaderWindow";

createRoot(document.getElementById("root")!).render(<ReaderWindow />);
```

Create `apps/desktop/src/reader/ReaderWindow.tsx`:

```tsx
import { open } from "@tauri-apps/plugin-dialog";
import type { SourceFormat } from "@voisynk/core";
import { useState } from "react";
import { ReadingView } from "../reading/ReadingView";
import { useReading } from "../reading/useReading";
import { commands, message } from "../tauri";

/** The reader window: paste text or open a .txt/.md file, then read it. */
export function ReaderWindow() {
  const reading = useReading();
  const [text, setText] = useState("");
  const [format, setFormat] = useState<SourceFormat>("text");
  const [problem, setProblem] = useState<string | null>(null);

  async function openFile() {
    setProblem(null);
    const path = await open({ multiple: false, filters: [{ name: "Text", extensions: ["txt", "md", "markdown"] }] });
    if (typeof path !== "string") return;
    try {
      const contents = await commands.readTextFile(path);
      const fileFormat: SourceFormat = /\.(md|markdown)$/i.test(path) ? "markdown" : "text";
      setText(contents);
      setFormat(fileFormat);
      reading.open(contents, fileFormat, `the file ${path.split("/").pop()}`);
    } catch (err) {
      setProblem(message(err));
    }
  }

  return (
    <div className="reader-page">
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text or Markdown…" aria-label="Your text" />
      <div className="reader-actions">
        <button type="button" onClick={() => reading.open(text, format, "the Voisynk window")} disabled={!text.trim()}>
          Read
        </button>
        <select aria-label="Format" value={format} onChange={(e) => setFormat(e.target.value as SourceFormat)}>
          <option value="text">Text</option>
          <option value="markdown">Markdown</option>
        </select>
        <button type="button" onClick={() => void openFile()}>
          Open file…
        </button>
        {problem && <span className="settings-problem">{problem}</span>}
      </div>
      <ReadingView reading={reading} maxTextHeight={360} />
    </div>
  );
}
```

- [ ] **Step 9: Typecheck and build**

```bash
npm run typecheck
(cd apps/desktop && npx vite build --logLevel warn && echo built)
```

Expected: the typecheck exits 0; the build prints `built` with no errors. (`apps/desktop/dist/` is gitignored.)

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json apps/desktop
git commit -m "desktop: the reading view, the panel and the reader window"
```

---

### Task 9: The screen picker and the settings window

- **The picker:** a full-screen transparent page with a crosshair. Dragging draws a box, releasing returns it, and Esc cancels.
- **Settings:** shortcut fields that record the next key combination, Autoplay, Panel position, Engine device, Launch at login, and the two permissions with "Open Settings".

Then the app is complete: the last step runs it.

**Files:**
- Create: `apps/desktop/{picker,settings}.html`, `apps/desktop/src/picker/{main.tsx,Picker.tsx,drag.ts}`, `apps/desktop/src/settings/{main.tsx,SettingsWindow.tsx,accelerator.ts}`
- Test: `apps/desktop/src/picker/drag.test.ts`, `apps/desktop/src/settings/accelerator.test.ts`
- Modify: `apps/desktop/vite.config.ts`

- [ ] **Step 1: Write the failing tests**

Create `apps/desktop/src/picker/drag.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dragBox } from "./drag";

describe("dragBox", () => {
  it("makes a box from any two corners", () => {
    expect(dragBox({ x: 10, y: 20 }, { x: 110, y: 70 })).toEqual({ x: 10, y: 20, width: 100, height: 50 });
    expect(dragBox({ x: 110, y: 70 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it("ignores a click or a tiny drag", () => {
    expect(dragBox({ x: 10, y: 20 }, { x: 12, y: 80 })).toBeNull();
    expect(dragBox({ x: 10, y: 20 }, { x: 10, y: 20 })).toBeNull();
  });
});
```

Create `apps/desktop/src/settings/accelerator.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { accelerator, shortcutLabel } from "./accelerator";

const press = (code: string, key: string, mods: Partial<Record<"altKey" | "shiftKey" | "metaKey" | "ctrlKey", boolean>> = {}) => ({
  code,
  key,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  ...mods,
});

describe("accelerator", () => {
  it("names a key with its modifiers", () => {
    expect(accelerator(press("Space", " ", { altKey: true }))).toBe("Alt+Space");
    expect(accelerator(press("Space", " ", { altKey: true, shiftKey: true }))).toBe("Alt+Shift+Space");
    expect(accelerator(press("KeyR", "®", { altKey: true, metaKey: true }))).toBe("Alt+Command+R");
    expect(accelerator(press("Digit5", "5", { ctrlKey: true }))).toBe("Control+5");
  });

  it("waits while only modifiers are held, and refuses a key without one", () => {
    expect(accelerator(press("AltLeft", "Alt", { altKey: true }))).toBeNull();
    expect(accelerator(press("KeyR", "r"))).toBeNull();
  });
});

describe("shortcutLabel", () => {
  it("shows modifiers as symbols", () => {
    expect(shortcutLabel("Alt+Shift+Space")).toBe("⌥⇧Space");
    expect(shortcutLabel("Control+Command+R")).toBe("⌃⌘R");
  });
});
```

- [ ] **Step 2: Run them to see them fail**

```bash
npm test -w apps/desktop
```

Expected: FAIL, with `Error: Cannot find module './drag'` and `Error: Cannot find module './accelerator'`; Task 8's `7 passed`.

- [ ] **Step 3: Make them pass**

Create `apps/desktop/src/picker/drag.ts`:

```ts
import type { Rect } from "../tauri";

/** The box between two corners of a drag, whichever way it went; null when it's too small to be a choice. */
export function dragBox(from: { x: number; y: number }, to: { x: number; y: number }, minimum = 4): Rect | null {
  const width = Math.abs(to.x - from.x);
  const height = Math.abs(to.y - from.y);
  if (width < minimum || height < minimum) return null;
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width, height };
}
```

Create `apps/desktop/src/settings/accelerator.ts`:

```ts
/** The parts of a key press a shortcut recorder needs (a subset of KeyboardEvent). */
export interface KeyPress {
  key: string;
  code: string;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

/**
 * The global-shortcut accelerator for a key press, e.g. ⌥⇧Space → "Alt+Shift+Space", or null while only
 * modifiers are held or without any modifier (a bare key would take that key from every app).
 */
export function accelerator(press: KeyPress): string | null {
  if (["Alt", "Shift", "Meta", "Control"].includes(press.key)) return null;
  const modifiers = [press.ctrlKey && "Control", press.altKey && "Alt", press.shiftKey && "Shift", press.metaKey && "Command"]
    .filter((m): m is string => Boolean(m));
  if (modifiers.length === 0) return null;
  // The physical key, so ⌥ (which changes the character typed) doesn't matter: "KeyR" → "R", "Digit5" → "5".
  const key = press.code.replace(/^Key/, "").replace(/^Digit/, "");
  return [...modifiers, key].join("+");
}

/** "Alt+Shift+Space" → "⌥⇧Space", for showing a shortcut. */
export function shortcutLabel(accelerator: string): string {
  const symbols: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘", CommandOrControl: "⌘" };
  const parts = accelerator.split("+");
  const key = parts.pop() ?? "";
  return parts.map((part) => symbols[part] ?? part).join("") + key;
}
```

```bash
npm test -w apps/desktop
```

Expected: `Tests  12 passed (12)`.

- [ ] **Step 4: The picker**

Create `apps/desktop/picker.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Pick from screen</title>
    <link rel="stylesheet" href="/src/app.css" />
  </head>
  <body class="picker">
    <div id="root"></div>
    <script type="module" src="/src/picker/main.tsx"></script>
  </body>
</html>
```

Create `apps/desktop/src/picker/main.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import { Picker } from "./Picker";

createRoot(document.getElementById("root")!).render(<Picker />);
```

Create `apps/desktop/src/picker/Picker.tsx`:

```tsx
import { useEffect, useRef, useState } from "react";
import { commands, type Rect } from "../tauri";
import { dragBox } from "./drag";

/** The box picker: drag a box over the screen to read the text in it; Esc cancels. */
export function Picker() {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Rect | null>(null);

  function finish(rect: Rect | null) {
    start.current = null;
    setBox(null);
    void commands.pickerDone(rect);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && finish(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="picker-surface"
      onMouseDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        setBox(null);
      }}
      onMouseMove={(e) => start.current && setBox(dragBox(start.current, { x: e.clientX, y: e.clientY }, 0))}
      onMouseUp={(e) => start.current && finish(dragBox(start.current, { x: e.clientX, y: e.clientY }))}
    >
      <div className="picker-hint">Drag a box around the text to read · Esc to cancel</div>
      {box && <div className="picker-box" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />}
    </div>
  );
}
```

- [ ] **Step 5: Settings**

Create `apps/desktop/settings.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Voisynk Settings</title>
    <link rel="stylesheet" href="/src/app.css" />
  </head>
  <body class="settings">
    <div id="root"></div>
    <script type="module" src="/src/settings/main.tsx"></script>
  </body>
</html>
```

Create `apps/desktop/src/settings/main.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import { SettingsWindow } from "./SettingsWindow";

createRoot(document.getElementById("root")!).render(<SettingsWindow />);
```

Create `apps/desktop/src/settings/SettingsWindow.tsx`:

```tsx
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { commands, message, type EngineStatus, type PanelPosition, type Permissions, type Settings, type Shortcuts } from "../tauri";
import { accelerator, shortcutLabel } from "./accelerator";

const POSITIONS: { value: PanelPosition; label: string }[] = [
  { value: "text", label: "Next to the text" },
  { value: "pointer", label: "Next to the pointer" },
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
];

const SHORTCUTS: { key: keyof Shortcuts; label: string }[] = [
  { key: "readSelection", label: "Read selection" },
  { key: "pickFromScreen", label: "Pick from screen" },
];

/** Settings: the two shortcuts, where the engine runs, launch at login, and the permissions. */
export function SettingsWindow() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({ state: "starting" });
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const [recording, setRecording] = useState<keyof Shortcuts | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function refreshPermissions() {
    commands.permissions().then(setPermissions, (err) => setProblem(message(err)));
  }

  useEffect(() => {
    void commands.getSettings().then(setSettings);
    void commands.engineStatus().then(setEngine);
    refreshPermissions();
    window.addEventListener("focus", refreshPermissions); // after granting one in System Settings
    const stops = [
      listen<Settings>("settings-changed", (event) => setSettings(event.payload)),
      listen<EngineStatus>("engine-status", (event) => setEngine(event.payload)),
    ];
    return () => {
      window.removeEventListener("focus", refreshPermissions);
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  function save(changes: Partial<Settings>) {
    if (!settings) return;
    setProblem(null);
    commands.updateSettings({ ...settings, ...changes }).then(setSettings, (err) => setProblem(message(err)));
  }

  useEffect(() => {
    if (!recording || !settings) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.key === "Escape") return setRecording(null);
      const keys = accelerator(event);
      if (!keys) return;
      setRecording(null);
      save({ shortcuts: { ...settings.shortcuts, [recording]: keys } });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [recording, settings]);

  if (!settings) return null;
  return (
    <div className="settings-page">
      <h2>Shortcuts</h2>
      {SHORTCUTS.map(({ key, label }) => (
        <div className="settings-row" key={key}>
          <span>{label}</span>
          <button type="button" onClick={() => setRecording(key)}>
            {recording === key ? "Press the keys… (Esc cancels)" : shortcutLabel(settings.shortcuts[key])}
          </button>
        </div>
      ))}

      <h2>Reading</h2>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.autoplay} onChange={(e) => save({ autoplay: e.target.checked })} /> Start
          reading as soon as text is picked
        </label>
      </div>
      <div className="settings-row">
        <span>Show the panel</span>
        <select value={settings.panelPosition} onChange={(e) => save({ panelPosition: e.target.value as PanelPosition })}>
          {POSITIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <h2>Speech engine</h2>
      <div className="settings-row">
        <span>Runs on</span>
        <select value={settings.device} onChange={(e) => save({ device: e.target.value as Settings["device"] })}>
          <option value="auto">Auto</option>
          <option value="cpu">CPU</option>
          <option value="mps">Apple GPU</option>
        </select>
      </div>
      <div className="settings-row">
        <span>
          Status: {engine.state}
          {engine.state === "failed" && <span className="settings-problem"> · {engine.error}</span>}
        </span>
        <button type="button" onClick={() => void commands.restartEngine()}>
          Restart engine
        </button>
      </div>
      <div className="settings-row">
        <label>
          <input type="checkbox" checked={settings.launchAtLogin} onChange={(e) => save({ launchAtLogin: e.target.checked })} />{" "}
          Launch at login
        </label>
      </div>

      <h2>Permissions</h2>
      {[
        { code: "accessibility", label: "Accessibility (read selected text)", granted: permissions?.accessibility },
        { code: "screen-recording", label: "Screen Recording (pick from screen)", granted: permissions?.screenRecording },
      ].map(({ code, label, granted }) => (
        <div className="settings-row" key={code}>
          <span>
            {granted ? "✓" : "✗"} {label}
          </span>
          {!granted && (
            <button type="button" onClick={() => void commands.openPermissionSettings(code)}>
              Open Settings
            </button>
          )}
        </div>
      ))}
      {problem && <p className="settings-problem">{problem}</p>}
    </div>
  );
}
```

- [ ] **Step 6: Build all four pages**

In `apps/desktop/vite.config.ts`:

Replace:

```ts
        reader: resolve(import.meta.dirname, "reader.html"),
      },
```

with:

```ts
        reader: resolve(import.meta.dirname, "reader.html"),
        picker: resolve(import.meta.dirname, "picker.html"),
        settings: resolve(import.meta.dirname, "settings.html"),
      },
```

- [ ] **Step 7: Run every suite**

```bash
export PATH="$HOME/.cargo/bin:$PATH"
npm test
npm run typecheck
(cd apps/desktop && npx vite build --logLevel warn && echo built)
(cd adapters/speech/kokoro && uv run python -m unittest 2>&1 | tail -3)
(cd adapters/macos && swift test 2>&1 | grep Executed | tail -1)
(cd apps/desktop/src-tauri && cargo test 2>&1 | grep 'test result: ok. 17')
```

Expected: Core `343 passed`, browser `8 passed`, desktop `12 passed`, the experiment `No test files found`; the typecheck exits 0; `built`; the engine `Ran 49 tests` and `OK`; Swift `Executed 12 tests, with 0 failures`; Rust `test result: ok. 17 passed`.

- [ ] **Step 8: Run the app once**

```bash
cd apps/desktop && npx tauri dev
```

Expected: after the build, a "V" appears in the menu bar and no Dock icon. Its menu shows `Engine: starting…`, then `Engine: ready` within about a minute; `~/Library/Logs/Voisynk/engine.log` ends with `warm-up done in …s`. Select a sentence in any app and press ⌥Space: macOS may first ask for Accessibility for your terminal (grant it, then press ⌥Space again). The panel opens next to the text, the ring turns around play, then it reads with the word highlighted. Quit from the menu, and check that no engine is left:

```bash
pgrep -fl server.py || echo "no engine left"
```

Expected: `no engine left`.

- [ ] **Step 9: Commit**

```bash
git add apps/desktop
git commit -m "desktop: the screen picker and the settings window"
```

---

### Task 10: Docs

**Files:**
- Modify: `README.md`, `TECHNICAL_DECISION.md`

- [ ] **Step 1: The README**

In `README.md`:

Edit 1 of 3. Replace:

```markdown
| `core/` | `@voisynk/core`: speakable text, sentences and word timing; speech documents made piece by piece through a `SpeechEngine`; and a `Reader` that plays them, driving audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `experiments/day3-timing/` | The Day 3 experiment: Kokoro speech generation (`speech/`) and a test page (`web/`) that uses Core. See its [FINDINGS.md](experiments/day3-timing/FINDINGS.md). |
```

with:

```markdown
| `core/` | `@voisynk/core`: speakable text, sentences and word timing; speech documents made piece by piece through a `SpeechEngine`; and a `Reader` that plays them, driving audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `interfaces/browser/` | `@voisynk/browser`: Core's adapters for a web view: audio through an `<audio>` element, the speech engine over HTTP, and voice labels. |
| `apps/desktop/` | The desktop app (Tauri + React): a macOS menu-bar app that reads selected text, a part of the screen, the clipboard or a file, with the moving word highlighted in a small panel. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `adapters/macos/` | `voisynk-mac`, the desktop app's macOS helper (Swift): the selected text, the text in part of the screen (on-device OCR), and permissions. |
| `experiments/day3-timing/` | The Day 3 experiment: Kokoro speech generation (`speech/`) and a test page (`web/`) that uses Core. See its [FINDINGS.md](experiments/day3-timing/FINDINGS.md). |
```

Edit 2 of 3. Replace:

```markdown
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run server.py --help                      # --device (GPU when there is one), --no-warm-up, --log-level, --idle-exit
uv run python -m unittest                    # the engine's tests (no model needed)
```

with:

```markdown
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run server.py --help                      # --device (GPU when there is one), --no-warm-up, --log-level, --idle-exit,
                                             # and for the desktop app: --allow-origin, --exit-with, --keep-warm
uv run python -m unittest                    # the engine's tests (no model needed)
```

Edit 3 of 3. Replace:

```markdown

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
```

with:

````markdown

### The desktop app (macOS 15.2 or later)

It needs [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/) and Xcode's Swift. The app starts the speech engine itself.

```bash
(cd adapters/macos && swift build -c release)   # the macOS helper; swift test runs its tests
cd apps/desktop
npx tauri dev                                    # the menu-bar app: ⌥Space reads the selection, ⌥⇧Space picks from the screen
(cd src-tauri && cargo test)                     # the app's Rust tests
```

macOS asks for Accessibility (to read the selection) and Screen Recording (to read the screen). While developing, it gives them to the app Voisynk was started from, such as Terminal or VS Code. The engine's log, with a header for each reading, is in `~/Library/Logs/Voisynk/engine.log`.

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
````

- [ ] **Step 2: TECHNICAL_DECISION §22**

In `TECHNICAL_DECISION.md`:

Replace:

```markdown
- A piece in flight can't be cancelled inside the engine: a new text or voice can wait behind it for up to about 5 s on the CPU (the 400-character cap bounds it).
```

with:

```markdown
- A piece in flight can't be cancelled inside the engine: a new text or voice can wait behind it for up to about 5 s on the CPU (the 400-character cap bounds it).

---

# 22. Desktop App (2026-10-23)

The first real interface is a **macOS menu-bar app** (Tauri v2 + React, as §13 proposed): select text anywhere and press ⌥Space, or drag a box over any part of the screen (⌥⇧Space), and a small panel next to the text reads it with the moving word highlighted. Spec: `docs/superpowers/specs/2026-10-18-desktop-app-design.md`.

- **Where the code lives:** Core is unchanged in shape (its API was tidied). The web-view adapters moved from the experiment into `@voisynk/browser`, which the app and the experiment share. Rust is the app's backbone: menu bar, windows, shortcuts, settings, and the engine and helper processes, mostly through official Tauri plugins. The macOS-specific work is a small Swift command-line helper, `voisynk-mac`, which the app runs and reads JSON from: the selected text (from the app's own ⌘C copy, with the clipboard restored; Accessibility for where it is) and the text in a screen rect (ScreenCaptureKit + Vision, on-device). Windows and Linux would get a sibling helper, with no change to Core or the UI.
- **The engine and the web view (closing the §20 note):** the app's windows call the engine directly. The engine sends CORS headers only to origins given with `--allow-origin` (the Vite dev server, or `tauri://localhost`), refuses other origins, and refuses any request whose `Host` isn't `127.0.0.1` or `localhost`, against DNS rebinding. `@voisynk/browser` makes the root-relative audio URLs absolute against the engine's address.
- **The engine's life:** the app starts it at launch on a free port and keeps it running. `--exit-with <app pid>` ends it if the app is killed.
- **Staying small and fast (measured on the development Mac):**
  - PyTorch kept every request's Apple GPU buffers, about 45 MB a request, since each text has its own length: the engine reached 14 GB in a day, swapped out, and the first request after a pause took 4–16 s. Emptying the MPS cache after each synthesis keeps it at about 2 GB, at no cost in speed.
  - macOS still pages an idle engine out within minutes on a busy Mac (first request 1.3–3.6 s after 12–20 idle minutes). `--keep-warm 3` speaks one short word after each 3 idle minutes, about 0.3–0.5 s of work, which keeps that at 0.6–0.8 s (warm: about 0.45 s).
- **The log** (`~/Library/Logs/Voisynk/engine.log`) is written for people: the app marks where each reading starts, and the engine logs one line per piece with the start of its text.

**Closed from §21:** the idle slowdown (the keep-warm).

**Still open:** a new reading still waits behind the previous reading's piece in flight; text copied from some pages starts with U+FFFC (FINDINGS §7h). Packaging (no Python install), the cache's size and format, and reading quality are the next sub-projects.
```

- [ ] **Step 3: Commit**

```bash
git add README.md TECHNICAL_DECISION.md
git commit -m "docs: the desktop app in the README and TECHNICAL_DECISION §22"
```

---

### Task 11: The user verifies

No code. The person who asked for the app runs through the spec's "Verification" list with the app from this branch (`cd apps/desktop && npx tauri dev`), and says what doesn't work. Fixes go in as their own commits, each with a test where one is possible.

The list, in short:
- **Read selection** in Safari, Chrome, TextEdit, VS Code, Notes and Terminal: the clipboard comes back exactly; paragraphs and list items keep their lines; the panel sits where the panel position setting says.
- **Pick from screen** on a web page, an image and a scanned PDF.
- **Read clipboard,** and the reader window with pasted text and an opened `.md` file.
- **Every desktop:** the panel and the picker show on the current Space, and above a full-screen app.
- **First run:** the permission prompts and the "Open Settings" buttons.
- **Settings:** both shortcuts changed (they work at once), autoplay off and on, every panel position, the engine device (the log shows the restart), launch at login.
- **Quit** leaves no `server.py`, also when the app is killed.
- **Staying fast:** after 15 idle minutes, a new reading starts in under 1 s on the Apple GPU; the engine stays near 2 GB after a long session.
- **The log:** each reading has its header, and its pieces show their first words.
- **Reading:** highlighting, click-to-seek, skips, voice switch, speed and stop in the panel and the window; one reading at a time; text with bullets, and with "constructor", read correctly.
