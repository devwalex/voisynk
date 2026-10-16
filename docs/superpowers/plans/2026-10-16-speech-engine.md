# Speech Engine Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read any text without pre-generated audio. Core gets a `SpeechEngine` interface, `prepareSpeech` and `reader.unload()`. Kokoro runs as a local Python HTTP engine with a disk cache. The Day 3 page reads its samples and pasted text through it.

**Architecture:**
- Core stays platform-free: `prepareSpeech` composes `toSpeakable`, then `engine.synthesize`, then `buildTimeline`, and only calls an interface.
- The engine (`adapters/speech/kokoro/`) is a standard-library `ThreadingHTTPServer` with three parts:
  - a `SpeechService`: validation, a sha256-keyed disk cache, and synthesis one at a time
  - a Kokoro pipeline on the fastest device (Apple GPU, NVIDIA GPU or CPU), warmed up in the background at start
  - logging of every step with its timing
  - an optional idle exit
- The page talks to it through a fetch-based `SpeechEngine` (`/api`, proxied by Vite).

**Tech Stack:**
- TypeScript 7 (strict), Vitest 5, Vite 8, npm workspaces.
- Python 3.12 with uv, Kokoro 0.9.4, soundfile, and stdlib `http.server` and `unittest`.

**Spec:** `docs/superpowers/specs/2026-10-15-speech-engine-design.md`

**Commits:** use the messages given. Do **not** add a `Co-Authored-By` trailer or any other attribution.

**Every code block was run in a prototype:**
- Each commit's TypeScript tests, typecheck and (from Task 3 on) Python tests were checked on their own.
- The live engine reproduced the reference word timings exactly for 12 of 12 sample and voice combinations.
- Edits are exact "Replace … with …" pairs. Each `Replace` text appears exactly once in its file.

**npm safety:** install with `--offline`. Never interrupt a running `npm install` or `npm ci`, because npm rolls back by deleting `node_modules`. **uv** needs the network once in Task 3, to fetch spaCy's English model.

---

## File map

| File | Task | Responsibility |
| --- | --- | --- |
| `core/src/speech/types.ts` | 1 | `SpeechRequest`, `Speech`, `SpeechEngine` |
| `core/src/speech/prepare.ts` (+ test) | 1 | `prepareSpeech(engine, source, { voice, format })` |
| `core/src/index.ts` | 1 | exports the speech API |
| `core/src/reader/{reader,types}.ts` (+ test) | 2 | `reader.unload()` |
| `adapters/speech/kokoro/pyproject.toml`, `uv.lock`, `.python-version`, `voices.txt` | 3 | The engine's Python environment (the experiment's pins, plus spaCy's model) |
| `adapters/speech/kokoro/kokoro_engine.py` | 3 | `synthesize(text, voice, wav_path) → words`, with lazy Kokoro and chunked WAV writing |
| `adapters/speech/kokoro/server.py` (+ `test_server.py`) | 3 | The HTTP API, cache, lock and idle exit |
| `experiments/day3-timing/web/vite.config.ts` | 4 | Proxies `/api` to the engine (no more `publicDir: "../out"`) |
| `experiments/day3-timing/web/src/httpEngine.ts` | 4 | `createHttpEngine(base)`: a fetch-based `SpeechEngine` |
| `experiments/day3-timing/web/index.html`, `src/main.ts` | 5 | A "Your text" box; samples and your text go through `prepareSpeech` |
| `experiments/day3-timing/web/src/types.ts` | 5 | Deleted. Its `SpeechResult` was only used for the pre-generated JSON. |
| `TECHNICAL_DECISION.md`, `FINDINGS.md`, `README.md` | 6 | The decision note (§20), findings §7f, and how to run the engine |
| `adapters/speech/kokoro/{kokoro_engine,server,test_server}.py`, `web/src/main.ts` | 7 | The device choice, the warm-up, logging, and the page's console timing line |
| `TECHNICAL_DECISION.md`, `FINDINGS.md`, `README.md` | 8 | GPU speed, warm-up and logging |

---

### Task 0: Worktree

No commit.

- [ ] **Step 1: Create the worktree and install**

From `/Users/usmansalami/projects/voisynk`:

```bash
git worktree add .worktrees/speech-engine -b feature/speech-engine main
cd .worktrees/speech-engine
npm ci --offline
npm test
npm run typecheck
```

Expected: tests report `Tests  250 passed (250)` for Core and `Tests  2 passed (2)` for the experiment. The typecheck exits 0.

- [ ] **Step 2: Copy the reference output, which Task 9 uses**

```bash
cp -R ../day3-timing-experiment/experiments/day3-timing/out experiments/day3-timing/out
ls experiments/day3-timing/out/*_*.json | wc -l
ls experiments/day3-timing/out/speakable | wc -l
```

Expected: `42`, then `7`. All later paths are relative to the worktree root.

---

### Task 1: `SpeechEngine` and `prepareSpeech`

**Files:**
- Create: `core/src/speech/types.ts`, `core/src/speech/prepare.ts`
- Test: `core/src/speech/prepare.test.ts`
- Modify: `core/src/index.ts`, and the `SpeechTiming` doc comment in `core/src/timing/types.ts`

- [ ] **Step 1: Create the types**

`core/src/speech/types.ts`:

```ts
import type { AudioSource } from "../reader/types";
import type { SpeechTiming } from "../timing/types";

/** What to say and in which voice. `text` is speakable text (see toSpeakable), already trimmed. */
export interface SpeechRequest {
  text: string;
  voice: string;
}

/** A speech engine's result: timings for the text it spoke, and audio a Reader can load. */
export interface Speech {
  timing: SpeechTiming;
  /** Owned by the engine (e.g. a URL to a cached file); callers never free it. */
  audio: AudioSource;
}

/** Turns speakable text into timed speech. Implemented per engine, e.g. over HTTP for Kokoro. */
export interface SpeechEngine {
  /** Voice ids this engine can use, in display order. Ids are opaque and stable. Rejects when the engine can't be reached. */
  voices(): Promise<string[]>;
  /**
   * Speak `request.text` exactly as given (no trimming or other normalising), in `request.voice`.
   * Resolves with `timing.text` equal to `request.text`, and words in speaking order with ascending
   * `start`, in seconds from the start of `audio`. The audio stays loadable at least while a Reader
   * holds it. Rejects with an Error whose message a user can read: for a voice not in voices(), an
   * unreachable engine, or a failed synthesis.
   */
  synthesize(request: SpeechRequest): Promise<Speech>;
}
```

- [ ] **Step 2: Write the failing tests**

`core/src/speech/prepare.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { prepareSpeech } from "./prepare";
import type { Speech, SpeechEngine, SpeechRequest } from "./types";

/** An engine that "speaks" by splitting on spaces (word i from i to i + 0.5 s) and records each request. */
function fakeEngine(override?: (request: SpeechRequest) => Speech) {
  const requests: SpeechRequest[] = [];
  const engine: SpeechEngine = {
    voices: async () => ["af_heart"],
    synthesize: async (request) => {
      requests.push(request);
      if (override) return override(request);
      const words = request.text
        .split(/\s+/)
        .filter(Boolean)
        .map((text, i) => ({ text, start: i, end: i + 0.5 }));
      return { timing: { text: request.text, words }, audio: `/api/audio/${requests.length}.wav` };
    },
  };
  return { engine, requests };
}

describe("prepareSpeech", () => {
  it("sends the speakable text, not the source, in the chosen voice", async () => {
    const { engine, requests } = fakeEngine();
    await prepareSpeech(engine, "Open users.json now.", { voice: "bf_emma" });
    expect(requests).toEqual([{ text: "Open users dot json now.", voice: "bf_emma" }]);
  });

  it("sends the speakable text trimmed, and still places words in the untrimmed source", async () => {
    const { engine, requests } = fakeEngine();
    const { timeline } = await prepareSpeech(engine, "  Hello there.  ", { voice: "af_heart" });
    expect(requests[0].text).toBe("Hello there.");
    expect(timeline.words[0].source).toEqual({ start: 2, end: 7 });
  });

  it("applies the Markdown format", async () => {
    const { engine, requests } = fakeEngine();
    await prepareSpeech(engine, "# Title\n\nSome **bold** text.", { voice: "af_heart", format: "markdown" });
    expect(requests[0].text).not.toContain("#");
    expect(requests[0].text).not.toContain("*");
  });

  it("builds the timeline from the engine's timing and passes the audio through", async () => {
    const { engine } = fakeEngine();
    const { timeline, audio } = await prepareSpeech(engine, "Open users.json now.", { voice: "af_heart" });
    expect(audio).toBe("/api/audio/1.wav");
    expect(timeline.speakable.source).toBe("Open users.json now.");
    // "users", "dot", "json" each map to their own piece of "users.json" in the source.
    expect(timeline.words.map((w) => w.source)).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 10 },
      { start: 10, end: 11 },
      { start: 11, end: 15 },
      { start: 16, end: 19 },
    ]);
  });

  it("rejects text with nothing to read, without calling the engine", async () => {
    const { engine, requests } = fakeEngine();
    await expect(prepareSpeech(engine, "  \n ", { voice: "af_heart" })).rejects.toThrow("Nothing to read.");
    // Not blank as a source, but nothing is left to say once it's speakable.
    await expect(prepareSpeech(engine, "<!-- note -->\n\n---", { voice: "af_heart", format: "markdown" })).rejects.toThrow(
      "Nothing to read.",
    );
    // No letter or digit: only punctuation, or an invisible character.
    await expect(prepareSpeech(engine, "... —", { voice: "af_heart" })).rejects.toThrow("Nothing to read.");
    await expect(prepareSpeech(engine, "\u200b", { voice: "af_heart" })).rejects.toThrow("Nothing to read.");
    expect(requests).toEqual([]);
  });

  it("passes an engine failure through unchanged", async () => {
    const failure = new Error("Speech engine not reachable at /api.");
    const engine: SpeechEngine = {
      voices: async () => [],
      synthesize: async () => {
        throw failure;
      },
    };
    await expect(prepareSpeech(engine, "Hello.", { voice: "af_heart" })).rejects.toBe(failure);
  });

  it("rejects timing for different text", async () => {
    const { engine } = fakeEngine(() => ({ timing: { text: "Something else.", words: [] }, audio: "/x.wav" }));
    await expect(prepareSpeech(engine, "Hello.", { voice: "af_heart" })).rejects.toThrow(
      "Speech timing was generated from different text than this speakable text.",
    );
  });
});
```

- [ ] **Step 3: Run them to make sure they fail**

```bash
npx vitest run --root core src/speech
```

Expected: FAIL with `Error: Cannot find module './prepare' imported from …/prepare.test.ts`.

- [ ] **Step 4: Implement**

`core/src/speech/prepare.ts`:

```ts
import type { AudioSource } from "../reader/types";
import { type SourceFormat, toSpeakable } from "../text/speakable/build";
import { buildTimeline } from "../timing/timeline";
import type { Timeline } from "../timing/types";
import type { SpeechEngine } from "./types";

export interface PrepareOptions {
  voice: string;
  /** How to read the source. Default "text". */
  format?: SourceFormat;
}

export interface PreparedSpeech {
  timeline: Timeline;
  audio: AudioSource;
}

/** Speakable text worth sending to an engine: it has at least one letter or digit. */
const SAYABLE = /[\p{L}\p{N}]/u;

/**
 * Rewrite `source` into speakable text, synthesize it, and place the timings: ready for
 * reader.load or reader.replace. Rejects with "Nothing to read." when the speakable text has no
 * letter or digit, and passes engine errors and timing mismatches through unchanged.
 */
export async function prepareSpeech(
  engine: SpeechEngine,
  source: string,
  options: PrepareOptions,
): Promise<PreparedSpeech> {
  const speakable = toSpeakable(source, { format: options.format });
  if (!SAYABLE.test(speakable.speakable)) throw new Error("Nothing to read.");
  // Trim here, so engines in any language never have to agree with JavaScript on what whitespace is.
  const speech = await engine.synthesize({ text: speakable.speakable.trim(), voice: options.voice });
  return { timeline: buildTimeline(speakable, speech.timing), audio: speech.audio };
}
```

- [ ] **Step 5: Note the trimming rule on `SpeechTiming`**

In `core/src/timing/types.ts`, replace:

```ts
/** What Core needs from any speech engine: the exact text it spoke and the timed words. */
```

with:

```ts
/** What Core needs from any speech engine: the exact text it spoke (buildTimeline tolerates surrounding whitespace) and the timed words. */
```

- [ ] **Step 6: Export it**

Append to the end of `core/src/index.ts`:

```ts

// Speech: turn source text into timed speech through a SpeechEngine, ready for a Reader.
export type { Speech, SpeechEngine, SpeechRequest } from "./speech/types";
export type { PrepareOptions, PreparedSpeech } from "./speech/prepare";
export { prepareSpeech } from "./speech/prepare";
```

- [ ] **Step 7: Run everything**

```bash
npx vitest run --root core src/speech
npm test
npm run typecheck
```

Expected: `Tests  7 passed (7)` for the file, then Core `257 passed (257)` and the experiment `2 passed (2)`. The typecheck exits 0. Core's no-DOM source typecheck covers `speech/`.

- [ ] **Step 8: Commit**

```bash
git add core/src/speech core/src/index.ts core/src/timing/types.ts
git commit -m "feat(core): SpeechEngine interface and prepareSpeech"
```

---

### Task 2: `reader.unload()`

**Files:**
- Modify: `core/src/reader/reader.ts`, `core/src/reader/types.ts`
- Test: `core/src/reader/reader.test.ts`

- [ ] **Step 1: Write the failing tests**

In `core/src/reader/reader.test.ts`:

Edit 1 of 2. Replace:

```ts
import { createFakeAudio } from "./fakeAudio";
import { createReader } from "./reader";
import type { ReaderState } from "./types";
```

with:

```ts
import { createFakeAudio, type FakeAudio } from "./fakeAudio";
import { createReader } from "./reader";
import type { Reader, ReaderState } from "./types";
```

Edit 2 of 2. Replace:

```ts
describe("subscribe and dispose", () => {
```

with:

```ts
describe("unload", () => {
  const EMPTY = { status: "empty", timeline: null, currentWord: -1, currentSentence: -1, error: null };

  it("returns to empty from stopped, playing, paused and ended, keeping the speed", async () => {
    const setups: Record<string, (reader: Reader, audio: FakeAudio) => void> = {
      stopped: () => {},
      playing: (reader) => reader.play(),
      paused: (reader) => {
        reader.play();
        reader.pause();
      },
      ended: (reader, audio) => {
        reader.play();
        audio.end();
      },
    };
    for (const [name, setup] of Object.entries(setups)) {
      const { audio, reader } = await loadedReader();
      reader.setSpeed(1.5);
      setup(reader, audio);
      reader.unload();
      expect(reader.getState(), name).toEqual({ ...EMPTY, speed: 1.5 });
      expect(audio.playing, name).toBe(false);
    }
  });

  it("publishes one snapshot", async () => {
    const { audio, reader, seen } = await loadedReader();
    reader.play();
    audio.advance(1.2);
    const before = seen.length;
    reader.unload();
    expect(seen.slice(before).map((s) => s.status)).toEqual(["empty"]);
  });

  it("clears an error", async () => {
    const { audio, reader } = await loadedReader();
    audio.emit({ type: "error", message: "decode failed" });
    reader.unload();
    expect(reader.getState().error).toBeNull();
  });

  it("leaves nothing to play: playback commands do nothing afterwards", async () => {
    const { audio, reader } = await loadedReader();
    reader.unload();
    const before = audio.calls.length;
    reader.play();
    reader.seekToWord(1);
    reader.nextSentence();
    reader.stop();
    expect(audio.calls.length).toBe(before);
    expect(reader.getState().status).toBe("empty");
  });

  it("makes a pending load stale", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const loading = reader.load(STORY, "a.wav");
    reader.unload();
    audio.resolveLoad("a.wav");
    await loading;
    expect(reader.getState()).toMatchObject(EMPTY);
  });

  it("drops a pending replace's place, and the replace neither seeks nor plays", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    audio.advance(2.1); // word 2, playing
    const replacing = reader.replace(STORY, "b.wav");
    reader.unload();
    const after = audio.calls.length;
    audio.resolveLoad("b.wav");
    await replacing;
    expect(reader.getState()).toMatchObject(EMPTY);
    expect(audio.calls.slice(after)).toEqual([]);
    // A replace now has no place to keep: nothing is loaded, so it acts like load.
    const next = reader.replace(STORY, "c.wav");
    audio.resolveLoad("c.wav");
    await next;
    expect(reader.getState()).toMatchObject({ status: "stopped", currentWord: -1 });
  });

  it("ignores an audio error that arrives afterwards", async () => {
    const { audio, reader } = await loadedReader();
    reader.play();
    reader.unload();
    audio.emit({ type: "error", message: "Could not play audio: old.wav" });
    expect(reader.getState()).toEqual({ ...EMPTY, speed: 1 });
  });

  it("ignores a play failure or load failure that arrives afterwards", async () => {
    const { audio, reader } = await loadedReader();
    audio.failNextPlay = new Error("NotAllowedError: autoplay blocked");
    reader.play();
    const loading = reader.load(STORY, "b.wav");
    reader.unload();
    audio.rejectLoad("b.wav", "Could not load audio: b.wav");
    await loading;
    await flush();
    expect(reader.getState()).toEqual({ ...EMPTY, speed: 1 });
  });

  it("clears a failed load's error without touching the audio", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    const loading = reader.load(STORY, "a.wav");
    audio.rejectLoad("a.wav", "Could not load audio: a.wav");
    await loading;
    reader.unload();
    expect(reader.getState()).toEqual({ ...EMPTY, speed: 1 });
    expect(audio.calls).toEqual(["load a.wav"]);
  });

  it("stops a load from reaching the audio when called during its loading notification", async () => {
    const audio = createFakeAudio();
    const reader = createReader(audio);
    reader.subscribe((state) => {
      if (state.status === "loading") reader.unload();
    });
    await reader.load(STORY, "a.wav");
    expect(reader.getState().status).toBe("empty");
    expect(audio.calls).not.toContain("load a.wav");
  });

  it("doesn't touch the audio when already empty", () => {
    const audio = createFakeAudio();
    createReader(audio).unload();
    expect(audio.calls).toEqual([]);
  });

  it("lets a later load work normally", async () => {
    const { audio, reader } = await loadedReader();
    reader.unload();
    const loading = reader.load(STORY, "b.wav");
    audio.resolveLoad("b.wav");
    await loading;
    expect(reader.getState()).toMatchObject({ status: "stopped", timeline: STORY, currentWord: -1 });
    reader.play();
    expect(reader.getState().status).toBe("playing");
  });

  it("does nothing after dispose", async () => {
    const { audio, reader } = await loadedReader();
    reader.dispose();
    const before = audio.calls.length;
    reader.unload();
    expect(audio.calls.length).toBe(before);
    expect(reader.getState().status).toBe("stopped");
  });
});

describe("subscribe and dispose", () => {
```

- [ ] **Step 2: Run them to make sure they fail**

```bash
npx vitest run --root core src/reader/reader.test.ts
```

Expected: FAIL. The 13 new tests fail with `TypeError: reader.unload is not a function`. In the file it shows as `Tests  13 failed | 48 passed (61)`.

- [ ] **Step 3: Add `unload` to the `Reader` interface**

In `core/src/reader/types.ts`:

Replace:

```ts
  /** Release the audio. Later commands do nothing,
```

with:

```ts
  /** Forget the loaded speech: back to "empty" (keeping the speed), cancelling any pending load or replace. */
  unload(): void;
  /** Release the audio. Later commands do nothing,
```

- [ ] **Step 4: Implement it**

In `core/src/reader/reader.ts`:

Edit 1 of 5. Replace:

```ts
  /** Bumped by every load, replace and dispose; a load whose id is no longer current is stale. */
```

with:

```ts
  /** Bumped by every load, replace, unload and dispose; a load whose id is no longer current is stale. */
```

Edit 2 of 5. Replace:

```ts
      case "error":
```

with:

```ts
      case "error":
        if (state.status === "empty") break; // nothing is loaded: the error belongs to audio that is gone
```

Edit 3 of 5. Replace:

```ts
    set({ status: "loading", timeline, currentWord: -1, currentSentence: -1, error: null });
    try {
```

with:

```ts
    set({ status: "loading", timeline, currentWord: -1, currentSentence: -1, error: null });
    if (id !== loadId) return "stale"; // a listener started something newer during that notification
    try {
```

Edit 4 of 5. Replace:

```ts
  function dispose(): void {
```

with:

```ts
  function unload(): void {
    if (disposed) return;
    const wasEmpty = state.status === "empty";
    loadId++; // a pending load or replace is now stale
    pendingResume = null;
    // Set "empty" first, so the "paused" event that follows changes nothing.
    set({ status: "empty", timeline: null, currentWord: -1, currentSentence: -1, error: null });
    if (!wasEmpty) audio.pause();
  }

  function dispose(): void {
```

Edit 5 of 5. Replace:

```ts
    setSpeed,
    dispose,
  };
```

with:

```ts
    setSpeed,
    unload,
    dispose,
  };
```

- [ ] **Step 5: Run everything**

```bash
npx vitest run --root core src/reader
npm test
npm run typecheck
```

Expected: `Tests  72 passed (72)` for the reader folder, then Core `270 passed (270)` and the experiment `2 passed (2)`. The typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add core/src/reader
git commit -m "feat(core): reader.unload() returns the Reader to empty"
```

---

### Task 3: The Kokoro engine

**Files:**
- Create: `adapters/speech/kokoro/{.python-version,uv.lock}` (copied), `pyproject.toml`, `voices.txt`, `kokoro_engine.py`, `server.py`
- Test: `adapters/speech/kokoro/test_server.py`

- [ ] **Step 1: Start from the experiment's pinned environment**

```bash
mkdir -p adapters/speech/kokoro
cp experiments/day3-timing/speech/.python-version experiments/day3-timing/speech/uv.lock adapters/speech/kokoro/
```

Create `adapters/speech/kokoro/pyproject.toml`:

```toml
[project]
name = "voisynk-kokoro"
version = "0.0.0"
requires-python = ">=3.10,<3.13"
dependencies = [
    "kokoro>=0.9.4",
    "soundfile>=0.12",
    "numpy>=1.26",
    "transformers>=4.40",
    # misaki (Kokoro's G2P) needs spaCy's English model; pin it so `uv sync` installs it
    # instead of misaki pip-installing it on first use (which needs the network at run time).
    "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl",
]
```

Create `adapters/speech/kokoro/voices.txt` (the experiment's list, with a header that describes the engine):

```
# Voices this engine offers (GET /api/voices), in display order: one Kokoro voice per line; "#" starts a comment.
af_heart    # US, female (the page's default)
af_bella    # US, female
af_nicole   # US, female, softer
am_michael  # US, male
bf_emma     # UK, female
bm_george   # UK, male
```

- [ ] **Step 2: Lock and install**

`uv lock` keeps every version pinned in the copied lock and only adds the spaCy model. It needs the network once, for the model's wheel on GitHub.

```bash
cd adapters/speech/kokoro
uv lock
uv sync
.venv/bin/python - <<'EOF'
import tomllib
a = {p["name"]: p.get("version") for p in tomllib.load(open("../../../experiments/day3-timing/speech/uv.lock", "rb"))["package"]}
b = {p["name"]: p.get("version") for p in tomllib.load(open("uv.lock", "rb"))["package"]}
print("removed:", sorted(set(a) - set(b)), "added:", sorted(set(b) - set(a)), "version changes:", sorted(k for k in set(a) & set(b) if a[k] != b[k]))
EOF
.venv/bin/python -c "import en_core_web_sm, kokoro; print('ok')"
cd ../../..
```

Expected:
- `uv lock` prints `Added en-core-web-sm v3.8.0` and `Removed pip v26.2.1`, plus the project rename.
- The check prints `removed: ['pip', 'voisynk-day3-speech'] added: ['en-core-web-sm', 'voisynk-kokoro'] version changes: []`.
- The last line prints `ok`.

`.venv/` is already gitignored.

- [ ] **Step 3: Write the engine module**

`adapters/speech/kokoro/kokoro_engine.py`:

```python
"""Kokoro speech with native word timings: the engine behind server.py.

Heavy imports (torch, Kokoro, espeak) happen on the first synthesis, so the server starts fast
and a cache hit never loads the model.
"""

import atexit
import shutil
import tempfile
from importlib.metadata import version
from pathlib import Path

SAMPLE_RATE = 24_000
REPO_ID = "hexgrad/Kokoro-82M"
# Part of every cache key: Kokoro and its phonemizer (misaki) both shape the timings.
# Bump the suffix when the output for the same input would change.
ENGINE_VERSION = f"kokoro-{version('kokoro')}+misaki-{version('misaki')}/1"


class SynthesisError(Exception):
    """Kokoro could not produce audio with word timings for a request."""


def _fix_espeak_data_path() -> None:
    """Work around espeakng-loader's bundled libespeak-ng on macOS (harmless elsewhere).

    The bundled dylib bakes in a CI-runner data path, and when misaki hands it the real
    espeak-ng-data directory it rejects it and exits ("Error processing file ... phontab").
    It accepts a directory P only if P/espeak-ng-data exists AND P/phontab exists, so build
    such a directory out of symlinks and point the phonemizer wrapper at it.
    """
    import espeakng_loader
    from phonemizer.backend.espeak.wrapper import EspeakWrapper

    data = Path(espeakng_loader.get_data_path())
    shim = Path(tempfile.mkdtemp(prefix="espeak-data-"))
    atexit.register(shutil.rmtree, shim, ignore_errors=True)
    for entry in data.iterdir():
        (shim / entry.name).symlink_to(entry)
    (shim / "espeak-ng-data").symlink_to(data)
    EspeakWrapper.set_data_path(str(shim))


_pipelines: dict = {}
_model = None
_espeak_fixed = False


def _pipeline_for(voice: str):
    """One Kokoro pipeline per language (the voice's first letter), created on first use.

    All pipelines share one model: the weights are the same for every language, and a second copy
    would cost another load and about 330 MB more memory.
    Not thread-safe on its own: the server only calls synthesize() under its synthesis lock.
    """
    global _espeak_fixed, _model
    # Import Kokoro before the espeak fix: importing it (via misaki) resets the espeak data path.
    import torch
    from kokoro import KModel, KPipeline

    if not _espeak_fixed:
        _fix_espeak_data_path()
        _espeak_fixed = True
    lang = voice[0]
    if lang not in _pipelines:
        if _model is None:
            device = "cuda" if torch.cuda.is_available() else "cpu"  # what KPipeline would choose itself
            _model = KModel(repo_id=REPO_ID).to(device).eval()
        _pipelines[lang] = KPipeline(lang_code=lang, repo_id=REPO_ID, model=_model)
    return _pipelines[lang]


def _has_letter_or_digit(text: str) -> bool:
    return any(ch.isalnum() for ch in text)


def synthesize(text: str, voice: str, wav_path: Path) -> list[dict]:
    """Speak `text` in `voice` into `wav_path` (24 kHz mono WAV), chunk by chunk.

    Returns the timed words ({text, start, end} in seconds, continuous across chunks).
    Raises SynthesisError when Kokoro fails or produces no audio or no word timestamps.
    """
    import soundfile as sf

    words: list[dict] = []
    offset = 0.0
    try:
        pipeline = _pipeline_for(voice)
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=voice):
                if result.audio is None:
                    continue
                audio = result.audio.cpu().numpy()
                for token in result.tokens or []:
                    if token.start_ts is None or token.end_ts is None:
                        continue
                    if not _has_letter_or_digit(token.text):
                        continue
                    words.append(
                        {
                            "text": token.text,
                            "start": round(offset + token.start_ts, 3),
                            "end": round(offset + token.end_ts, 3),
                        }
                    )
                wav.write(audio)
                offset += len(audio) / SAMPLE_RATE
    except Exception as err:  # Kokoro raises when a voice can't be loaded or synthesis fails
        raise SynthesisError(f"Kokoro could not synthesize with voice {voice}: {err}") from err
    if offset == 0:
        raise SynthesisError(f"Kokoro produced no audio for voice {voice}.")
    if not words:
        raise SynthesisError(f"Kokoro produced audio but no word timestamps for voice {voice}.")
    return words
```

Two details matter here:
- **Import Kokoro before the espeak fix.** Importing Kokoro (through misaki) resets espeak's data path. If the fix runs first, espeak exits the whole process with `Error processing file …/phontab`.
- **Heavy imports wait for the first synthesis.** That keeps the server's start fast, and lets the tests run without the model.

- [ ] **Step 4: Write the failing server tests**

`adapters/speech/kokoro/test_server.py`:

```python
"""Tests for server.py with a fake synthesizer: no model, no network. Run: uv run python -m unittest -v"""

import http.client
import json
import socket
import tempfile
import threading
import time
import unittest
from pathlib import Path

import kokoro_engine
import server

VOICES = ["af_heart", "bf_emma"]
WAV = b"RIFF fake wav"  # 13 bytes


class FakeSynth:
    """Writes a placeholder WAV and one timed word per space-separated token; records each call.

    `fail` makes it raise; `gate` makes it wait until the test sets the event.
    """

    def __init__(self, fail: Exception | None = None, gate: threading.Event | None = None):
        self.calls: list[tuple[str, str]] = []
        self.fail = fail
        self.gate = gate

    def __call__(self, text: str, voice: str, wav_path: Path) -> list[dict]:
        self.calls.append((text, voice))
        if self.gate:
            self.gate.wait(timeout=5)
        if self.fail:
            wav_path.write_bytes(b"partial")
            raise self.fail
        wav_path.write_bytes(WAV)
        return [{"text": word, "start": i, "end": i + 0.5} for i, word in enumerate(text.split())]


class ServerTest(unittest.TestCase):
    def start(
        self,
        synth: FakeSynth | None = None,
        cache_dir: Path | None = None,
        idle: float | None = None,
        read_timeout: float = server.READ_TIMEOUT,
    ):
        self.synth = synth or FakeSynth()
        self.cache_dir = cache_dir or Path(tempfile.mkdtemp(prefix="voisynk-test-cache-"))
        service = server.SpeechService(self.cache_dir, VOICES, self.synth, "test-engine/1")
        self.server = server.EngineServer(("127.0.0.1", 0), service, idle, read_timeout)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def tearDown(self) -> None:
        if self.thread.is_alive():
            self.stop()
        else:
            self.server.server_close()

    def request(self, method: str, path: str, body: bytes | None = None, headers: dict | None = None):
        """(status, headers, body) for one request; POSTs default to Content-Type: application/json."""
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        all_headers = {"Content-Type": "application/json"} if method == "POST" else {}
        all_headers.update(headers or {})
        conn.request(method, path, body=body, headers=all_headers)
        response = conn.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        conn.close()
        return result

    def speak(self, body: object) -> tuple[int, dict]:
        status, _, data = self.request("POST", "/api/speech", json.dumps(body).encode())
        return status, json.loads(data)

    def test_lists_the_voices(self) -> None:
        self.start()
        status, _, data = self.request("GET", "/api/voices")
        self.assertEqual((status, json.loads(data)), (200, VOICES))

    def test_speaks_the_text_exactly_as_sent_and_returns_words_and_an_audio_url(self) -> None:
        self.start()
        status, body = self.speak({"text": "Hello there.", "voice": "bf_emma"})
        self.assertEqual(status, 200)
        self.assertEqual(body["text"], "Hello there.")
        self.assertEqual(body["voice"], "bf_emma")
        self.assertEqual(body["sampleRate"], kokoro_engine.SAMPLE_RATE)
        self.assertRegex(body["audio"], r"^/api/audio/[0-9a-f]{64}\.wav$")
        self.assertEqual(body["words"], [{"text": "Hello", "start": 0, "end": 0.5}, {"text": "there.", "start": 1, "end": 1.5}])
        self.assertEqual(self.synth.calls, [("Hello there.", "bf_emma")])

    def test_does_not_trim_or_otherwise_change_the_text(self) -> None:
        self.start()
        _, body = self.speak({"text": " Hi.\x1c", "voice": "af_heart"})
        self.assertEqual(body["text"], " Hi.\x1c")  # Python's strip() would drop both ends
        self.assertEqual(self.synth.calls, [(" Hi.\x1c", "af_heart")])

    def test_rejects_bad_requests_with_400(self) -> None:
        self.start()
        cases = [
            b"not json",
            b"\xff\xfe",
            b"[1, 2]",
            b'{"voice": "af_heart"}',
            b'{"text": 5, "voice": "af_heart"}',
            b'{"text": "Hi"}',
            b'{"text": "Hi", "voice": 7}',
            b'{"text": "  ", "voice": "af_heart"}',
            b'{"text": "\\ud800 hi", "voice": "af_heart"}',  # a lone surrogate
        ]
        for body in cases:
            status, _, data = self.request("POST", "/api/speech", body)
            self.assertEqual(status, 400, body)
            self.assertIn("error", json.loads(data))
        self.assertEqual(self.synth.calls, [])

    def test_rejects_a_bad_content_length_with_400(self) -> None:
        self.start()
        for length in ["abc", "\xb2"]:  # "²" is a digit to str.isdigit(), but not to int()
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
            conn.putrequest("POST", "/api/speech")
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", length)
            conn.endheaders()
            self.assertEqual(conn.getresponse().status, 400, repr(length))
            conn.close()

    def test_rejects_a_body_that_is_too_large_with_413_without_reading_it(self) -> None:
        self.start()
        status, _, _ = self.request("POST", "/api/speech", b"{}", {"Content-Length": str(server.MAX_BODY + 1)})
        self.assertEqual(status, 413)

    def test_rejects_requests_that_are_not_json_with_415(self) -> None:
        # A cross-site page can send text/plain without a CORS preflight; it must not reach synthesis.
        self.start()
        body = json.dumps({"text": "Hi.", "voice": "af_heart"}).encode()
        status, _, _ = self.request("POST", "/api/speech", body, {"Content-Type": "text/plain"})
        self.assertEqual(status, 415)
        self.assertEqual(self.synth.calls, [])

    def test_rejects_an_unknown_voice(self) -> None:
        self.start()
        status, body = self.speak({"text": "Hi.", "voice": "zz_nobody"})
        self.assertEqual(status, 400)
        self.assertIn("zz_nobody", body["error"])

    def test_rejects_text_that_is_too_long_with_413(self) -> None:
        self.start()
        status, _ = self.speak({"text": "a" * (server.MAX_TEXT + 1), "voice": "af_heart"})
        self.assertEqual(status, 413)

    def test_reports_a_synthesis_failure_as_500_and_caches_nothing(self) -> None:
        self.start(FakeSynth(fail=kokoro_engine.SynthesisError("Kokoro produced no audio for voice af_heart.")))
        status, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, body), (500, {"error": "Kokoro produced no audio for voice af_heart."}))
        self.assertEqual(list(self.cache_dir.iterdir()), [])

    def test_caches_results_across_requests_and_server_restarts(self) -> None:
        self.start()
        first = self.speak({"text": "Hi there.", "voice": "af_heart"})
        second = self.speak({"text": "Hi there.", "voice": "af_heart"})
        self.assertEqual(first, second)
        self.assertEqual(len(self.synth.calls), 1)
        self.stop()
        self.start(cache_dir=self.cache_dir)  # a fresh server with the same cache
        self.assertEqual(self.speak({"text": "Hi there.", "voice": "af_heart"}), first)
        self.assertEqual(self.synth.calls, [])

    def test_rebuilds_a_corrupt_cache_entry(self) -> None:
        self.start()
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        key = first["audio"].split("/")[-1].removesuffix(".wav")
        (self.cache_dir / f"{key}.json").write_text("{not json")
        status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, again), (200, first))
        self.assertEqual(len(self.synth.calls), 2)

    def test_synthesizes_identical_concurrent_requests_once(self) -> None:
        gate = threading.Event()
        self.start(FakeSynth(gate=gate))
        results: list[tuple[int, dict]] = []
        threads = [threading.Thread(target=lambda: results.append(self.speak({"text": "Hi.", "voice": "af_heart"}))) for _ in range(2)]
        for thread in threads:
            thread.start()
        time.sleep(0.2)  # both requests are in: one synthesizing, one waiting on the lock
        gate.set()
        for thread in threads:
            thread.join(timeout=5)
        self.assertEqual(len(results), 2)
        self.assertEqual(results[0], results[1])
        self.assertEqual(len(self.synth.calls), 1)

    def test_serves_cached_audio_and_404s_anything_else(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        status, headers, data = self.request("GET", body["audio"])
        self.assertEqual((status, data), (200, WAV))
        self.assertEqual(headers["Accept-Ranges"], "bytes")
        self.assertIn("immutable", headers["Cache-Control"])  # content-addressed: safe to keep forever
        for path in ["/api/audio/" + "0" * 64 + ".wav", "/api/audio/../server.py", "/api/audio/" + "A" * 64 + ".wav", "/api/nope"]:
            self.assertEqual(self.request("GET", path)[0], 404, path)
        self.assertEqual(self.request("POST", "/api/nope", b"{}")[0], 404)

    def test_serves_byte_ranges_so_browsers_can_seek(self) -> None:
        self.start()
        _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
        cases = {
            "bytes=2-5": (206, WAV[2:6], "bytes 2-5/13"),
            "bytes=9-": (206, WAV[9:], "bytes 9-12/13"),
            "bytes=-4": (206, WAV[-4:], "bytes 9-12/13"),
            "bytes=5-99": (206, WAV[5:], "bytes 5-12/13"),
            "bytes=0-1,4-5": (200, WAV, None),  # several ranges: the whole file
        }
        for header, (status, data, content_range) in cases.items():
            got_status, headers, got_data = self.request("GET", body["audio"], headers={"Range": header})
            self.assertEqual((got_status, got_data), (status, data), header)
            self.assertEqual(headers.get("Content-Range"), content_range, header)
        status, headers, _ = self.request("GET", body["audio"], headers={"Range": "bytes=20-"})
        self.assertEqual((status, headers["Content-Range"]), (416, "bytes */13"))

    def test_exits_after_being_idle(self) -> None:
        self.start(idle=0.3)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())

    def test_stays_up_while_requests_keep_coming(self) -> None:
        self.start(idle=0.4)
        for _ in range(4):
            time.sleep(0.15)
            self.request("GET", "/api/voices")
        self.assertTrue(self.thread.is_alive())

    def test_stays_up_during_a_synthesis_longer_than_the_idle_limit(self) -> None:
        gate = threading.Event()
        self.start(FakeSynth(gate=gate), idle=0.3)
        speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
        speaking.start()
        time.sleep(0.8)
        self.assertTrue(self.thread.is_alive())
        gate.set()
        speaking.join(timeout=5)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())

    def test_drops_a_stalled_connection_quietly_so_idle_exit_still_happens(self) -> None:
        self.start(idle=0.3, read_timeout=0.3)
        stalled = socket.create_connection(("127.0.0.1", self.port))
        stalled.sendall(b"POST /api/speech HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{")
        stalled.settimeout(3)
        self.assertEqual(stalled.recv(1024), b"")  # closed without an answer, rather than a 500
        self.thread.join(timeout=4)
        self.assertFalse(self.thread.is_alive())
        stalled.close()


if __name__ == "__main__":
    unittest.main()
```

```bash
cd adapters/speech/kokoro && uv run --offline python -m unittest 2>&1 | tail -3; cd ../../..
```

Expected: FAIL with `ModuleNotFoundError: No module named 'server'`.

- [ ] **Step 5: Write the server**

`adapters/speech/kokoro/server.py`:

```python
"""Voisynk's local speech engine: Kokoro behind a small HTTP API, with a disk cache.

Usage (from adapters/speech/kokoro):
    uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH]

Endpoints (127.0.0.1 only):
    GET  /api/voices              -> ["af_heart", ...]
    POST /api/speech {text, voice} -> {text, voice, sampleRate, audio, words}  (text spoken exactly as sent)
    GET  /api/audio/<key>.wav     -> the cached WAV (supports a single byte Range, so browsers can seek)
Errors are JSON: {"error": "..."}.
"""

import argparse
import hashlib
import json
import os
import re
import signal
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import kokoro_engine

HERE = Path(__file__).resolve().parent
MAX_TEXT = 100_000
# Comfortably above the largest valid body (MAX_TEXT characters, JSON-escaped), and far below anything harmful.
MAX_BODY = 2_000_000
# Seconds a connection may stall while sending its request; synthesis time doesn't count.
READ_TIMEOUT = 30.0
AUDIO_PATH = re.compile(r"/api/audio/([0-9a-f]{64})\.wav")
RANGE = re.compile(r"bytes=(\d*)-(\d*)")

Synthesize = Callable[[str, str, Path], list[dict]]


def default_cache_dir() -> Path:
    """$XDG_CACHE_HOME/voisynk/speech, else ~/Library/Caches (macOS) or ~/.cache."""
    if os.environ.get("XDG_CACHE_HOME"):
        return Path(os.environ["XDG_CACHE_HOME"]) / "voisynk" / "speech"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "voisynk" / "speech"
    return Path.home() / ".cache" / "voisynk" / "speech"


def read_voices(path: Path) -> list[str]:
    """Voice ids from a voices file: one per line, "#" starts a comment."""
    voices = []
    for line in path.read_text(encoding="utf-8").splitlines():
        name = line.split("#", 1)[0].strip()
        if name:
            voices.append(name)
    return voices


def byte_range(header: str | None, size: int) -> tuple[int, int, int]:
    """(status, first, last) bytes to send for a Range header, inclusive.

    200 for the whole file (no header, or one we don't parse, such as several ranges),
    206 for one satisfiable range, 416 when the range lies outside the file.
    """
    match = RANGE.fullmatch(header.strip()) if header else None
    if not match or match.groups() == ("", ""):
        return 200, 0, size - 1
    first, last = match.groups()
    if first:
        start = int(first)
        end = min(int(last), size - 1) if last else size - 1
    else:  # "bytes=-N": the last N bytes
        if int(last) == 0:
            return 416, 0, size - 1
        start, end = max(0, size - int(last)), size - 1
    if start >= size or start > end:
        return 416, 0, size - 1
    return 206, start, end


class RequestError(Exception):
    """A request the client got wrong; `status` is the HTTP status to answer with."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class SpeechService:
    """Validation, the disk cache and synthesis, with no HTTP in it (so tests can fake synthesis)."""

    def __init__(self, cache_dir: Path, voices: list[str], synthesize: Synthesize, engine_version: str):
        self.cache_dir = cache_dir
        self.voices = voices
        self.synthesize = synthesize
        self.engine_version = engine_version
        # One synthesis at a time: there is one model, and parallel runs would double memory.
        self.lock = threading.Lock()
        cache_dir.mkdir(parents=True, exist_ok=True)

    def key(self, text: str, voice: str) -> str:
        return hashlib.sha256(f"{self.engine_version}\0{voice}\0{text}".encode()).hexdigest()

    def speak(self, body: object) -> dict:
        """Answer a /api/speech body: from the cache, or by synthesizing. Raises RequestError."""
        if not isinstance(body, dict):
            raise RequestError(400, "Expected a JSON object with text and voice.")
        text, voice = body.get("text"), body.get("voice")
        if not isinstance(text, str) or not isinstance(voice, str):
            raise RequestError(400, "text and voice must both be strings.")
        try:
            text.encode("utf-8")
        except UnicodeEncodeError as err:  # e.g. a lone surrogate escaped in the JSON
            raise RequestError(400, "text is not valid Unicode.") from err
        # Speak the text exactly as sent: clients trim it, and the reply's text must match the request.
        if not text.strip():
            raise RequestError(400, "text is empty.")
        if len(text) > MAX_TEXT:
            raise RequestError(413, f"text is longer than {MAX_TEXT} characters.")
        if voice not in self.voices:
            raise RequestError(400, f"Unknown voice {voice!r}. Available: {', '.join(self.voices)}.")

        key = self.key(text, voice)
        cached = self._cached(key)
        if cached is not None:
            return cached
        with self.lock:
            cached = self._cached(key)  # another request may have made it while we waited
            if cached is not None:
                return cached
            tmp_wav = self._temp(f".{key}.", ".wav.tmp")
            try:
                words = self.synthesize(text, voice, tmp_wav)
                os.replace(tmp_wav, self.cache_dir / f"{key}.wav")
            except Exception as err:  # SynthesisError, or anything unexpected from the synthesizer
                tmp_wav.unlink(missing_ok=True)
                raise RequestError(500, str(err)) from err
            result = {
                "text": text,
                "voice": voice,
                "sampleRate": kokoro_engine.SAMPLE_RATE,
                "audio": f"/api/audio/{key}.wav",
                "words": words,
            }
            # The JSON goes last: an entry counts as cached only once both files exist.
            self._write_atomically(self.cache_dir / f"{key}.json", json.dumps(result).encode())
            return result

    def _temp(self, prefix: str, suffix: str) -> Path:
        """A new, uniquely named file in the cache directory (unique even across engine processes)."""
        fd, name = tempfile.mkstemp(dir=self.cache_dir, prefix=prefix, suffix=suffix)
        os.close(fd)
        return Path(name)

    def _write_atomically(self, path: Path, data: bytes) -> None:
        tmp = self._temp(f".{path.name}.", ".tmp")
        try:
            tmp.write_bytes(data)
            os.replace(tmp, path)
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise

    def _cached(self, key: str) -> dict | None:
        """The cached result for `key`, or None; an unreadable entry counts as missing and is rebuilt."""
        path = self.cache_dir / f"{key}.json"
        if not path.is_file() or not (self.cache_dir / f"{key}.wav").is_file():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def audio_file(self, path: str) -> Path | None:
        """The cached WAV for an /api/audio/<key>.wav path, or None (bad key or not cached)."""
        match = AUDIO_PATH.fullmatch(path)
        if not match:
            return None
        wav = self.cache_dir / f"{match.group(1)}.wav"
        return wav if wav.is_file() else None


class Handler(BaseHTTPRequestHandler):
    server: "EngineServer"

    def setup(self) -> None:
        # A socket timeout, so a client that stalls mid-request can't hold a handler (and idle exit) forever.
        self.timeout = self.server.read_timeout
        super().setup()

    def do_GET(self) -> None:
        with self.server.busy():
            if self.path == "/api/voices":
                self.send_json(200, self.server.service.voices)
                return
            wav = self.server.service.audio_file(self.path)
            if wav is None:
                self.send_json(404, {"error": f"Not found: {self.path}"})
                return
            self.send_audio(wav)

    def do_POST(self) -> None:
        with self.server.busy():
            if self.path != "/api/speech":
                self.send_json(404, {"error": f"Not found: {self.path}"})
                return
            try:
                # Requiring JSON makes browsers preflight cross-site requests, which this server never allows,
                # so other web pages can't make it synthesize.
                content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                if content_type != "application/json":
                    raise RequestError(415, "Send the body as application/json.")
                length = self.headers.get("Content-Length") or "0"
                if not (length.isascii() and length.isdigit()):
                    raise RequestError(400, "Content-Length must be a number of bytes.")
                if int(length) > MAX_BODY:
                    raise RequestError(413, f"Body is larger than {MAX_BODY} bytes.")
                try:
                    body = json.loads(self.rfile.read(int(length)) or b"null")
                except (json.JSONDecodeError, UnicodeDecodeError) as err:
                    raise RequestError(400, "Body is not valid JSON.") from err
                self.send_json(200, self.server.service.speak(body))
            except RequestError as err:
                self.send_json(err.status, {"error": str(err)})
            except TimeoutError:  # the client stalled mid-request: drop it quietly
                self.close_connection = True
            except (BrokenPipeError, ConnectionResetError):  # the client left (e.g. a page reload); the result is cached
                self.close_connection = True
            except Exception as err:  # never leave the client without an answer
                self.send_json(500, {"error": f"Speech engine error: {err}"})

    def send_json(self, status: int, body: object) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_audio(self, wav: Path) -> None:
        """Stream the WAV, or the one byte range asked for: browsers need ranges to seek in audio."""
        size = wav.stat().st_size
        status, start, end = byte_range(self.headers.get("Range"), size)
        self.send_response(status)
        self.send_header("Accept-Ranges", "bytes")
        if status == 416:
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_header("Content-Type", "audio/wav")
        # Keys are content hashes, so a URL's audio never changes: let the browser keep what it has
        # (it then needn't ask the engine again to replay or seek).
        self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        self.send_header("Content-Length", str(end - start + 1))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        try:
            with wav.open("rb") as audio:
                audio.seek(start)
                remaining = end - start + 1
                while remaining > 0:
                    chunk = audio.read(min(64 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):  # browsers often abort audio requests mid-way; normal
            self.close_connection = True


class EngineServer(ThreadingHTTPServer):
    """The HTTP server, plus an optional exit after `idle_exit_seconds` with no requests."""

    daemon_threads = True

    def __init__(
        self,
        address: tuple[str, int],
        service: SpeechService,
        idle_exit_seconds: float | None = None,
        read_timeout: float = READ_TIMEOUT,
    ):
        super().__init__(address, Handler)
        self.service = service
        self.read_timeout = read_timeout
        self._active = 0
        self._last_activity = time.monotonic()
        self._activity = threading.Lock()
        if idle_exit_seconds:
            threading.Thread(target=self._exit_when_idle, args=(idle_exit_seconds,), daemon=True).start()

    def busy(self) -> "_Busy":
        return _Busy(self)

    def _exit_when_idle(self, limit: float) -> None:
        # A request still sending its headers isn't counted yet; if one lands in that instant it is cut off,
        # and the client sees the engine as gone (as it must handle anyway, e.g. if espeak kills the process).
        while True:
            time.sleep(min(limit / 4, 5.0))
            with self._activity:
                idle = self._active == 0 and time.monotonic() - self._last_activity >= limit
            if idle:
                print(f"Idle for {limit:g}s; exiting.", file=sys.stderr, flush=True)
                self.shutdown()
                return


class _Busy:
    """Marks a request in progress, so the idle timer never fires during a long synthesis."""

    def __init__(self, server: EngineServer):
        self.server = server

    def __enter__(self) -> None:
        with self.server._activity:
            self.server._active += 1

    def __exit__(self, *_: object) -> None:
        with self.server._activity:
            self.server._active -= 1
            self.server._last_activity = time.monotonic()


def positive_minutes(value: str) -> float:
    minutes = float(value)
    if minutes <= 0:
        raise argparse.ArgumentTypeError("must be a number of minutes above 0")
    return minutes


def main() -> None:
    parser = argparse.ArgumentParser(description="Voisynk's local Kokoro speech engine.")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--idle-exit", type=positive_minutes, metavar="MINUTES", help="exit after this many idle minutes")
    parser.add_argument("--cache-dir", type=Path, default=None)
    args = parser.parse_args()

    cache_dir = args.cache_dir or default_cache_dir()
    service = SpeechService(cache_dir, read_voices(HERE / "voices.txt"), kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle)
    port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
    print(f"Voisynk speech engine on http://127.0.0.1:{port} (cache: {cache_dir})", flush=True)
    # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
```

- [ ] **Step 6: Run the tests**

```bash
cd adapters/speech/kokoro && uv run --offline python -m unittest 2>&1 | tail -3; cd ../../..
npm test
```

Expected: `Ran 19 tests` then `OK`. The server prints one line per request to stderr while tests run, which is normal. Core stays at `270`, and the experiment at `2`.

- [ ] **Step 7: Commit**

```bash
git add adapters/speech/kokoro
git status --short
git commit -m "feat(engine): local Kokoro speech engine over HTTP, with a disk cache"
```

Before committing, check `git status --short`. It must list exactly these 7 files, and no `.venv` or `__pycache__`:
- `.python-version`
- `kokoro_engine.py`
- `pyproject.toml`
- `server.py`
- `test_server.py`
- `uv.lock`
- `voices.txt`

---

### Task 4: HTTP engine client and the `/api` proxy (experiment)

**Files:**
- Modify: `experiments/day3-timing/web/vite.config.ts` (whole file shown)
- Create: `experiments/day3-timing/web/src/httpEngine.ts`

It's `fetch` code, so there's no unit test. It's covered by the typecheck now, and by Task 9's checks.

- [ ] **Step 1: Proxy `/api` to the engine**

Replace the whole of `experiments/day3-timing/web/vite.config.ts` with:

```ts
import { defineConfig } from "vite";

// The page talks to the local speech engine (adapters/speech/kokoro/server.py) through /api.
export default defineConfig({
  server: {
    proxy: {
      "/api": process.env.VOISYNK_ENGINE_URL || "http://127.0.0.1:8787",
    },
  },
});
```

- [ ] **Step 2: Write the client**

`experiments/day3-timing/web/src/httpEngine.ts`:

```ts
import type { Speech, SpeechEngine } from "@voisynk/core";

/**
 * A SpeechEngine backed by the local speech server (adapters/speech/kokoro/server.py) at `base`.
 * `base` must be exactly "/api" on the page's own origin: the server answers with root-relative /api/audio/... URLs.
 * Moves to interfaces/ with the desktop app.
 */
export function createHttpEngine(base = "/api"): SpeechEngine {
  const unreachable = `Speech engine not reachable at ${base}. Start it with: cd adapters/speech/kokoro && uv run server.py`;
  const unexpected = (path: string) => new Error(`The speech engine at ${base} gave an unexpected answer to ${path}.`);

  /** The parsed JSON body; rejects with the server's error, or `unreachable` when there is no JSON answer. */
  async function call(path: string, init?: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, init);
    } catch {
      throw new Error(unreachable);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // Not JSON, e.g. the dev proxy's error page when the engine is down.
      throw new Error(unreachable);
    }
    if (!response.ok) {
      const message = (body as { error?: unknown } | null)?.error;
      throw new Error(typeof message === "string" ? message : `HTTP ${response.status}`);
    }
    return body;
  }

  return {
    async voices() {
      const body = await call("/voices");
      if (!Array.isArray(body) || !body.every((voice) => typeof voice === "string")) throw unexpected("/voices");
      return body;
    },
    async synthesize(request): Promise<Speech> {
      const body = (await call("/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      })) as { text?: unknown; audio?: unknown; words?: unknown } | null;
      // Fail here, readably, rather than deep in the Reader: e.g. another program answering on the engine's port.
      if (typeof body?.audio !== "string" || !Array.isArray(body.words) || body.text !== request.text) {
        throw unexpected("/speech");
      }
      return { timing: { text: body.text, words: body.words as Speech["timing"]["words"] }, audio: body.audio };
    },
  };
}
```

When the engine is down, Vite's proxy answers `502` with an empty body. The client treats any non-JSON answer as "not reachable".

- [ ] **Step 3: Typecheck and commit**

```bash
npm run typecheck
npm test
git add experiments/day3-timing/web/vite.config.ts experiments/day3-timing/web/src/httpEngine.ts
git commit -m "feat(day3): HTTP speech engine client and /api dev proxy"
```

Expected: the typecheck exits 0, Core `270`, experiment `2`.

---

### Task 5: The page reads through the live engine

**Files:**
- Modify: `experiments/day3-timing/web/index.html`, `experiments/day3-timing/web/src/main.ts` (whole file shown)
- Delete: `experiments/day3-timing/web/src/types.ts`

- [ ] **Step 1: Add the "Your text" box and a status line**

In `experiments/day3-timing/web/index.html`:

Edit 1 of 2. Replace:

```html
      #error {
        color: #c92a2a;
      }
```

with:

```html
      #error {
        color: #c92a2a;
      }
      #status {
        color: #495057;
      }
      #your-text {
        width: 100%;
        box-sizing: border-box;
        font: inherit;
      }
```

Edit 2 of 2. Replace:

```html
    <p id="error" hidden></p>
```

with:

```html
    <textarea id="your-text" rows="4" placeholder="Paste text or Markdown to read…" aria-label="Your text"></textarea>
    <div class="controls">
      <select id="format" aria-label="Format">
        <option value="text">Text</option>
        <option value="markdown">Markdown</option>
      </select>
      <button id="read">Read your text</button>
    </div>

    <p id="status" hidden></p>
    <p id="error" hidden></p>
```

- [ ] **Step 2: Replace the whole of `experiments/day3-timing/web/src/main.ts` with:**

```ts
import { createReader, prepareSpeech, type SourceFormat, type TimelineWord } from "@voisynk/core";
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
/** Plays the audio and tracks the reading position; the page only prepares speech, renders and forwards input. */
const reader = createReader(createHtmlAudio(audio));
/** Voice to select first, when the engine has it. */
const DEFAULT_VOICE = "af_heart";
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
/** Bumped by every new choice of text or voice, so slow speech can't load over a newer choice. */
let requestId = 0;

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

/** A readable message for anything thrown. */
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Unload the Reader and clear the text: nothing old stays playable or on screen. */
function clearText(): void {
  reader.unload();
  opened = null;
  render([], "");
  spokenBox.textContent = "";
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

/**
 * Speak `choice` in `voice` and hand it to the Reader: `replace` (keeping the place) when the
 * Reader already holds this same text and `keepPlace` is set, otherwise `load` from the start.
 */
async function open(choice: Choice, voice: string, keepPlace: boolean): Promise<void> {
  const id = ++requestId;
  errorBox.hidden = true;
  const sameText = keepPlace && opened?.source === choice.source && opened.format === choice.format;
  if (!sameText) clearText(); // new text: nothing old stays playable while this one is generated
  showStatus("Generating speech…");
  try {
    const { timeline, audio: source } = await prepareSpeech(engine, choice.source, { voice, format: choice.format });
    if (id !== requestId) return; // a newer choice was made; let it win
    render(timeline.words, timeline.speakable.source);
    spokenBox.textContent = timeline.speakable.speakable;
    opened = choice;
    showStatus("Loading audio…");
    await (sameText ? reader.replace(timeline, source) : reader.load(timeline, source));
    if (id === requestId) showStatus(null);
  } catch (err) {
    if (id === requestId) fail(message(err));
  }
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
  if (id === requestId) await open(choice, voiceSelect.value, false);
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
  if (chosen) void open(chosen, voiceSelect.value, true);
});
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
applySpeed();
void choose(SAMPLES[sampleSelect.value]);
```

- [ ] **Step 3: Delete the pre-generated result type**

```bash
git rm -q experiments/day3-timing/web/src/types.ts
```

- [ ] **Step 4: Check, test, typecheck and build**

```bash
grep -nE 'fetch\(|out/|voices\.json|manifest|SpeechResult' experiments/day3-timing/web/src/main.ts || echo "no pre-generated loading left"
npm test
npm run typecheck
cd experiments/day3-timing/web
node --input-type=module -e '
import { build } from "vite";
await build({ logLevel: "warn", build: { outDir: "../out/.verify/vite-check", emptyOutDir: true } });
'
for s in "Hello, welcome to Voisynk" "Speech engine not reachable" "Nothing to read."; do grep -l "$s" ../out/.verify/vite-check/assets/*.js >/dev/null && echo "bundled: $s"; done
cd ../../..
```

Expected:
- `no pre-generated loading left`.
- Core `270`, experiment `2`, and the typecheck exits 0.
- The build prints at most a `[PLUGIN_TIMINGS]` notice, and then three `bundled:` lines: the sample text, the client's message and `prepareSpeech`'s message.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/index.html experiments/day3-timing/web/src/main.ts
git commit -m "feat(day3): page reads samples and your own text through the live engine"
```

---

### Task 6: Docs

**Files:**
- Modify: `TECHNICAL_DECISION.md`, `experiments/day3-timing/FINDINGS.md`, `README.md`

- [ ] **Step 1: Add the decision note**

Append to the end of `TECHNICAL_DECISION.md` (it ends with a `---` line and a blank line):

```markdown
# 20. Speech Engine (2026-10-15)

Kokoro (§4) now runs as a **local Python HTTP engine** behind Core's `SpeechEngine` interface (`adapters/speech/kokoro/server.py`). Core never fetches anything itself: `prepareSpeech` calls the interface, and the engine returns word timings plus an audio URL it owns.

Measured on the development Mac (CPU, `af_heart`):

| Measure | Value |
| --- | --- |
| Cold start | about 8 s (imports 5.3 s, model load 2.7 s), paid on the first request that misses the cache |
| Generation speed | 0.15–0.21× real time: a 105 s text takes about 16 s |
| Memory | about 1.0 GB after the model loads (one model, shared by US and UK voices); about 2.0 GB peak during a 105 s text |
| On disk | Python environment 909 MB (torch 553 MB); model 327 MB, plus about 0.5 MB per voice |

How it stays light: the model loads lazily, results are cached on disk (a repeat takes about 1 ms and never loads the model), and `--idle-exit N` frees all of it after N idle minutes. During playback the engine only serves the finished audio file; its responses can be cached forever (the URLs are content hashes), so the browser rarely needs to ask again.

**Still to decide, in the packaging sub-project, after a short spike:** how the engine ships without a Python install.

- **Frozen Python sidecar** (for example PyInstaller, started by Tauri): the same code and timings we validated, but likely 1 GB or more per platform, mostly torch.
- **ONNX engine** (Rust in Tauri, or in the webview): much smaller, but whether it gives word timestamps, and whether its phonemizer matches misaki + espeak, is unproven.

Either one plugs in behind `SpeechEngine` without changing Core, the Reader or the UI.

Notes for that sub-project, from reviewing this one:

- **The webview's origin won't be the engine's.** Audio URLs are root-relative (`/api/audio/…`), the server sends no CORS headers, and it answers the browser's CORS preflight with 501. Tauri needs a proxy or custom protocol, or a CORS allowlist plus absolute audio URLs; plan it together with a `Host` allowlist against DNS rebinding. Cached JSON stores the audio URL, so a URL change needs per-response URLs or a cache-version bump.
- **Windows:** the macOS espeak workaround builds a folder of symlinks, which fails on Windows without Developer Mode, so it should run on macOS only. Windows has no SIGTERM, so exit handlers won't run there.
- **Linux:** torch pulls about 43 `nvidia-*` CUDA packages; a frozen sidecar needs the CPU-only torch index.
- **Long texts:** the 100,000-character limit means about 20 minutes of synthesis holding the one-at-a-time lock, with no cancellation. A lower limit may be wiser until segmented synthesis exists.
- Leftover temporary files from a killed engine (`.*.tmp` in the cache, `espeak-data-*` in the temp folder) are worth sweeping at startup.
```

- [ ] **Step 2: Add FINDINGS §7f and a §8 bullet**

In `experiments/day3-timing/FINDINGS.md`:

Edit 1 of 2. Replace:

```markdown
## 8. Changes to TECHNICAL_DECISION.md
```

with:

```markdown
## 7f. Live speech

Spec: `docs/superpowers/specs/2026-10-15-speech-engine-design.md`.

**How it works:** the page no longer needs pre-generated audio. Samples and pasted text (Text or Markdown) go through Core's `prepareSpeech` to the local engine (`cd adapters/speech/kokoro && uv run server.py`), and Vite forwards `/api` to it. Results are cached on disk, so a repeat is instant.

The page calls `reader.unload()` before generating speech for a new text and after any failure, so old audio can never play behind an error or while new speech is generated.

**Results:**
- **Timings match the reference exactly.** All 7 samples with `af_heart`, and `long` with each of the other 5 voices: every word's text, start and end equals the pre-generated `out/` JSON (12 of 12, zero difference).
- **The audio is not bit-identical, and can't be.** Kokoro adds random noise when synthesizing, so the same sentence generated twice differs by about 10% RMS, while the length and every word timing stay identical. Comparisons should use timings and length, not samples.
- **Speed:** whole-text generation runs at 0.15–0.21× real time once the model is loaded (about 16 s for the 105 s `complex` sample). A cache hit takes about 1 ms.

**Pitfalls found:**
- misaki resets espeak's data path when Kokoro is imported, so the macOS workaround must run after `import kokoro`, or espeak exits the whole process. `kokoro_engine.py` imports Kokoro first.
- Each Kokoro `KPipeline` loads its own model by default, so a UK voice after a US one cost another load and about 330 MB more memory. The engine now shares one `KModel` across languages (a UK voice adds about 19 MB), and the timings still match the reference 12 of 12.
- Browsers need byte ranges to seek in audio, so the engine serves `Range` requests (`206`); before, Vite's static server did.

**Dependency:** spaCy's `en_core_web_sm` is now a pinned dependency of the engine. Before, misaki pip-installed it on first use, which needed the network at run time.

**Known gaps:**
- The wait grows with length (about 15% of the audio duration); there's no streaming or first-chunk playback yet.
- The engine process dies if espeak hits a fatal error.
- The cache has no size limit.
- A superseded request can't be cancelled: a long synthesis keeps the engine busy even after the page has moved on.
- Requests queue: the engine synthesizes one at a time, so choosing a long text and then a short one makes the short one wait (the long one is cached for later).
- The page has no request timeout: a hung engine leaves "Generating speech…" up until another choice.
- Building the timeline grows faster than linearly on very large texts (about 15 s for 200,000 words). That's small next to synthesis time today, but worth fixing before chunked synthesis.

## 8. Changes to TECHNICAL_DECISION.md
```

Edit 2 of 2. Replace:

```markdown
Play, Space and ←/→ then still play that hidden sample, and the page's error stays on screen.
```

with:

```markdown
Play, Space and ←/→ then still play that hidden sample, and the page's error stays on screen. **Closed (2026-10-16):** the page now calls `reader.unload()` before each new text and after any failure (§7f).
```

Then append to the end of the file:

```markdown
- **Speech engine (2026-10-15):** Kokoro runs as a local Python HTTP engine behind Core's `SpeechEngine`, with lazy loading, a disk cache and an optional idle exit. See TECHNICAL_DECISION.md §20 for the numbers, and for the packaging decision (frozen Python sidecar or ONNX) that is still open.
```

- [ ] **Step 3: Update the README**

In `README.md`:

Edit 1 of 2. Replace:

```markdown
| `experiments/day3-timing/` |
```

with:

```markdown
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `experiments/day3-timing/` |
```

Edit 2 of 2. Replace:

````markdown
npm run dev -w experiments/day3-timing/web   # the experiment page
```

The page needs generated audio in `experiments/day3-timing/out/` (gitignored). Create it with `experiments/day3-timing/generate-all.sh`.
````

with:

````markdown
npm run dev -w experiments/day3-timing/web   # the experiment page
```

The page reads text through the local speech engine. Start it in a second terminal (it needs [uv](https://docs.astral.sh/uv/); the first run downloads about 1 GB of Python packages and the Kokoro model):

```bash
cd adapters/speech/kokoro
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run python -m unittest                    # the engine's tests (no model needed)
```

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
````

- [ ] **Step 4: Commit**

```bash
git add TECHNICAL_DECISION.md experiments/day3-timing/FINDINGS.md README.md
git commit -m "docs: speech engine decision, findings and README"
```

---

### Task 7: Run on the GPU, warm up at start, and log timings

Added after listening: on the CPU a long pasted text took about 20 s before playback. The engine now runs Kokoro on the fastest device (Apple GPU, then NVIDIA, then CPU), warms up at start, and logs every step with its timing. Machines without a GPU keep CPU speed; fast first audio, designed CPU-first, is the next sub-project.

**Files:**
- Modify: `adapters/speech/kokoro/test_server.py`, `adapters/speech/kokoro/kokoro_engine.py`, `adapters/speech/kokoro/server.py`, `experiments/day3-timing/web/src/main.ts`

- [ ] **Step 1: Write the failing tests**

In `adapters/speech/kokoro/test_server.py`:

Edit 1 of 4. Replace:

```python
import http.client
import json
import socket
import tempfile
```

with:

```python
import http.client
import json
import logging
import socket
import tempfile
```

Edit 2 of 4. Replace:

```python
import unittest
from pathlib import Path

import kokoro_engine
import server

VOICES = ["af_heart", "bf_emma"]
```

with:

```python
import unittest
from pathlib import Path
from unittest import mock

import kokoro_engine
import server

logging.getLogger("voisynk").addHandler(logging.NullHandler())  # keep log lines out of the test output

VOICES = ["af_heart", "bf_emma"]
```

Edit 3 of 4. Replace:

```python
        self.assertEqual(len(self.synth.calls), 2)

    def test_synthesizes_identical_concurrent_requests_once(self) -> None:
        gate = threading.Event()
```

with:

```python
        self.assertEqual(len(self.synth.calls), 2)

    def test_rebuilds_a_cache_entry_without_words(self) -> None:
        self.start()
        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
        key = first["audio"].split("/")[-1].removesuffix(".wav")
        (self.cache_dir / f"{key}.json").write_text('{"text": "Hi."}')
        status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
        self.assertEqual((status, again), (200, first))
        self.assertEqual(len(self.synth.calls), 2)

    def test_synthesizes_identical_concurrent_requests_once(self) -> None:
        gate = threading.Event()
```

Edit 4 of 4. Replace:

```python
        stalled.close()


if __name__ == "__main__":
```

with:

```python
        stalled.close()

    def test_logs_each_speech_request_with_its_timing(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="INFO") as logs:
            self.speak({"text": "Hi there.", "voice": "af_heart"})
            self.speak({"text": "Hi there.", "voice": "af_heart"})
            self.speak({"text": "Hi.", "voice": "zz_nobody"})
        lines = "\n".join(logs.output)
        self.assertRegex(lines, r"speech af_heart · 9 chars · miss · [\d.]+s · 2 words")
        self.assertRegex(lines, r"speech af_heart · 9 chars · hit · \d+ ms · 2 words")
        self.assertIn("WARNING:voisynk.server:speech request failed: 400 Unknown voice 'zz_nobody'", lines)

    def test_logs_a_failed_synthesis_as_an_error(self) -> None:
        self.start(FakeSynth(fail=kokoro_engine.SynthesisError("Kokoro gave no word timings.")))
        with self.assertLogs("voisynk.server", level="ERROR") as logs:
            self.speak({"text": "Hi.", "voice": "af_heart"})
        [line] = logs.output
        self.assertTrue(line.startswith("ERROR:voisynk.server:speech request failed: 500 Kokoro gave no word timings."))
        self.assertIn("Traceback", line)  # a 500 is a bug or a Kokoro failure: keep its cause

    def test_logs_plain_request_lines_only_at_debug(self) -> None:
        self.start()
        with self.assertLogs("voisynk.server", level="DEBUG") as logs:
            self.request("GET", "/api/voices")
        self.assertTrue(any(line.startswith("DEBUG:") and "GET /api/voices" in line for line in logs.output))
        with self.assertNoLogs("voisynk.server", level="INFO"):
            self.request("GET", "/api/voices")

    def test_warm_up_holds_the_synthesis_lock(self) -> None:
        gate = threading.Event()
        self.start()
        entered = threading.Event()
        warming = threading.Thread(target=self.server.warm_up, args=(lambda: (entered.set(), gate.wait(5)),))
        warming.start()
        self.assertTrue(entered.wait(5))
        speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
        speaking.start()
        time.sleep(0.3)
        self.assertEqual(self.synth.calls, [])  # the request waits for the warm-up
        gate.set()
        speaking.join(timeout=5)
        warming.join(timeout=5)
        self.assertEqual(len(self.synth.calls), 1)

    def test_a_failed_warm_up_is_logged_and_harmless(self) -> None:
        self.start()

        def broken() -> None:
            raise RuntimeError("no GPU after all")

        with self.assertLogs("voisynk.server", level="WARNING") as logs:
            self.server.warm_up(broken)
        self.assertIn("warm-up failed: no GPU after all", logs.output[0])
        self.assertEqual(self.speak({"text": "Hi.", "voice": "af_heart"})[0], 200)

    def test_idle_exit_waits_for_the_warm_up(self) -> None:
        gate = threading.Event()
        self.start(idle=0.3)
        warming = threading.Thread(target=self.server.warm_up, args=(lambda: gate.wait(5),))
        warming.start()
        time.sleep(0.8)
        self.assertTrue(self.thread.is_alive())
        gate.set()
        warming.join(timeout=5)
        self.thread.join(timeout=3)
        self.assertFalse(self.thread.is_alive())



class WarmUpTest(unittest.TestCase):
    def test_speaks_once_with_the_first_voice_of_each_language(self) -> None:
        with mock.patch.object(kokoro_engine, "synthesize") as synthesize:
            kokoro_engine.warm_up(["af_heart", "am_adam", "bf_emma", "bm_george"])
        self.assertEqual([call.args[1] for call in synthesize.call_args_list], ["af_heart", "bf_emma"])


class DeviceTest(unittest.TestCase):
    def gpus(self, mps: bool, cuda: bool):
        return mock.patch("torch.backends.mps.is_available", return_value=mps), mock.patch(
            "torch.cuda.is_available", return_value=cuda
        )

    def test_uses_the_requested_device(self) -> None:
        self.assertEqual(kokoro_engine.pick_device("cpu"), "cpu")

    def test_prefers_the_apple_gpu_then_nvidia_then_the_cpu(self) -> None:
        for mps, cuda, expected in [(True, True, "mps"), (False, True, "cuda"), (False, False, "cpu")]:
            patch_mps, patch_cuda = self.gpus(mps, cuda)
            with patch_mps, patch_cuda:
                self.assertEqual(kokoro_engine.pick_device(), expected)

    def test_refuses_a_requested_device_that_is_not_there(self) -> None:
        patch_mps, patch_cuda = self.gpus(False, False)
        with patch_mps, patch_cuda, self.assertRaisesRegex(ValueError, "device 'cuda' isn't available"):
            kokoro_engine.pick_device("cuda")

    def test_picks_an_available_device_on_this_machine(self) -> None:
        self.assertIn(kokoro_engine.pick_device(), kokoro_engine.DEVICES)


class QuietPhonemizerTest(unittest.TestCase):
    def test_phonemizer_warnings_stay_out_of_the_engine_log(self) -> None:
        from phonemizer.logger import get_logger

        get_logger()  # what the phonemizer does when Kokoro sets it up; it resets the logger's level
        with self.assertNoLogs(level="WARNING"):
            logging.getLogger("phonemizer").warning("words count mismatch on 100.0%% of the lines (1/1)")


if __name__ == "__main__":
```

- [ ] **Step 2: Run them and watch them fail**

```bash
cd adapters/speech/kokoro
uv run python -m unittest 2>&1 | tail -1
```

Expected: `FAILED (failures=5, errors=8)` out of 32. The 13 new tests fail (no `pick_device`, `warm_up` or logging yet); the 19 earlier tests still pass.

- [ ] **Step 3: Device, warm-up and timing logs in the engine**

In `adapters/speech/kokoro/kokoro_engine.py`:

Edit 1 of 7. Replace:

```python
"""Kokoro speech with native word timings: the engine behind server.py.

Heavy imports (torch, Kokoro, espeak) happen on the first synthesis, so the server starts fast
and a cache hit never loads the model.
"""

import atexit
import shutil
import tempfile
from importlib.metadata import version
from pathlib import Path

SAMPLE_RATE = 24_000
```

with:

```python
"""Kokoro speech with native word timings: the engine behind server.py.

Heavy imports (Kokoro, espeak) happen on the first synthesis or warm-up, so a cache hit never
needs the model.
"""

import atexit
import logging
import os
import shutil
import tempfile
import time
from importlib.metadata import version
from pathlib import Path

# Let operations the Apple GPU (MPS) lacks run on the CPU instead of failing. Must be set before torch loads.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

log = logging.getLogger("voisynk.engine")
# The phonemizer warns about every code block ("words count mismatch"); harmless, and it drowns the useful lines.
# It sets its own logger up as quiet but lets records pass on to ours; stop that. (It resets the level, not this.)
logging.getLogger("phonemizer").propagate = False

SAMPLE_RATE = 24_000
```

Edit 2 of 7. Replace:

```python
class SynthesisError(Exception):
    """Kokoro could not produce audio with word timings for a request."""
```

with:

```python
DEVICES = ("cpu", "mps", "cuda")


class SynthesisError(Exception):
    """Kokoro could not produce audio with word timings for a request."""


def pick_device(requested: str | None = None) -> str:
    """`requested` if given, else the fastest available: Apple GPU (mps), then NVIDIA (cuda), then cpu.

    On this project's Mac the Apple GPU runs Kokoro about 2.7x faster than the CPU, with identical timings.
    Raises ValueError when `requested` isn't available on this machine.
    """
    import torch

    available = {"mps": torch.backends.mps.is_available(), "cuda": torch.cuda.is_available(), "cpu": True}
    if requested:
        if not available[requested]:
            raise ValueError(f"device {requested!r} isn't available on this machine")
        return requested
    return next(device for device, ok in available.items() if ok)


_device: str | None = None


def configure(device: str | None) -> None:
    """Choose the device the model will run on (None: the fastest available). Call before the first synthesis."""
    global _device
    _device = device
```

Edit 3 of 7. Replace:

```python
    Not thread-safe on its own: the server only calls synthesize() under its synthesis lock.
    """
    global _espeak_fixed, _model
    # Import Kokoro before the espeak fix: importing it (via misaki) resets the espeak data path.
    import torch
    from kokoro import KModel, KPipeline
```

with:

```python
    Not thread-safe on its own: the server only calls synthesize() under its synthesis lock.
    """
    global _espeak_fixed, _model, _device
    started = time.perf_counter()
    # Import Kokoro before the espeak fix: importing it (via misaki) resets the espeak data path.
    from kokoro import KModel, KPipeline
```

Edit 4 of 7. Replace:

```python
    if lang not in _pipelines:
        if _model is None:
            device = "cuda" if torch.cuda.is_available() else "cpu"  # what KPipeline would choose itself
            _model = KModel(repo_id=REPO_ID).to(device).eval()
        _pipelines[lang] = KPipeline(lang_code=lang, repo_id=REPO_ID, model=_model)
    return _pipelines[lang]
```

with:

```python
    if lang not in _pipelines:
        if _model is None:
            _device = pick_device(_device)
            _model = KModel(repo_id=REPO_ID).to(_device).eval()
            log.info("model loaded on %s in %.1fs (imports included)", _device, time.perf_counter() - started)
            started = time.perf_counter()
        _pipelines[lang] = KPipeline(lang_code=lang, repo_id=REPO_ID, model=_model)
        log.info("pronunciation for language %r ready in %.1fs", lang, time.perf_counter() - started)
    return _pipelines[lang]
```

Edit 5 of 7. Replace:

```python
    words: list[dict] = []
    offset = 0.0
    try:
        pipeline = _pipeline_for(voice)
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=voice):
```

with:

```python
    words: list[dict] = []
    offset = 0.0
    first_chunk: float | None = None
    try:
        pipeline = _pipeline_for(voice)
        started = time.perf_counter()
        with sf.SoundFile(wav_path, "w", samplerate=SAMPLE_RATE, channels=1, format="WAV", subtype="PCM_16") as wav:
            for result in pipeline(text, voice=voice):
```

Edit 6 of 7. Replace:

```python
                wav.write(audio)
                offset += len(audio) / SAMPLE_RATE
    except Exception as err:  # Kokoro raises when a voice can't be loaded or synthesis fails
        raise SynthesisError(f"Kokoro could not synthesize with voice {voice}: {err}") from err
```

with:

```python
                wav.write(audio)
                offset += len(audio) / SAMPLE_RATE
                if first_chunk is None:
                    first_chunk = time.perf_counter() - started
    except Exception as err:  # Kokoro raises when a voice can't be loaded or synthesis fails
        raise SynthesisError(f"Kokoro could not synthesize with voice {voice}: {err}") from err
```

Edit 7 of 7. Replace:

```python
    if not words:
        raise SynthesisError(f"Kokoro produced audio but no word timestamps for voice {voice}.")
    return words
```

with:

```python
    if not words:
        raise SynthesisError(f"Kokoro produced audio but no word timestamps for voice {voice}.")
    took = time.perf_counter() - started
    log.info(
        "synthesized %.1fs of audio in %.1fs (%.1fx real-time speed) · first chunk %.1fs · %s",
        offset, took, offset / took, first_chunk or 0.0, _device,
    )
    return words


def warm_up(voices: list[str]) -> None:
    """Load the model and speak one short sentence per language, so first requests needn't wait for either.

    On the Apple GPU the very first run is several times slower (it compiles its kernels), and each
    language's pronunciation setup loads on its first use; this pays both early.
    """
    started = time.perf_counter()
    first_per_language: dict[str, str] = {}
    for voice in voices:
        first_per_language.setdefault(voice[0], voice)
    with tempfile.TemporaryDirectory() as tmp:
        for voice in first_per_language.values():
            synthesize("Getting ready to read.", voice, Path(tmp) / f"{voice}.wav")
    log.info("warm-up done in %.1fs", time.perf_counter() - started)
```

- [ ] **Step 4: Logging, flags and the warm-up thread in the server**

In `adapters/speech/kokoro/server.py`:

Edit 1 of 12. Replace:

```python
Usage (from adapters/speech/kokoro):
    uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH]

Endpoints (127.0.0.1 only):
```

with:

```python
Usage (from adapters/speech/kokoro):
    uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH]
                     [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]

Endpoints (127.0.0.1 only):
```

Edit 2 of 12. Replace:

```python
import hashlib
import json
import os
import re
```

with:

```python
import hashlib
import json
import logging
import os
import re
```

Edit 3 of 12. Replace:

```python
Synthesize = Callable[[str, str, Path], list[dict]]
```

with:

```python
Synthesize = Callable[[str, str, Path], list[dict]]

log = logging.getLogger("voisynk.server")
```

Edit 4 of 12. Replace:

```python
            raise RequestError(400, f"Unknown voice {voice!r}. Available: {', '.join(self.voices)}.")

        key = self.key(text, voice)
        cached = self._cached(key)
        if cached is not None:
            return cached
        with self.lock:
            cached = self._cached(key)  # another request may have made it while we waited
            if cached is not None:
                return cached
            tmp_wav = self._temp(f".{key}.", ".wav.tmp")
```

with:

```python
            raise RequestError(400, f"Unknown voice {voice!r}. Available: {', '.join(self.voices)}.")

        started = time.perf_counter()
        label = f"speech {voice} · {len(text):,} chars"
        key = self.key(text, voice)
        cached = self._cached(key)
        if cached is not None:
            log.info("%s · hit · %.0f ms · %d words", label, (time.perf_counter() - started) * 1000, len(cached["words"]))
            return cached
        with self.lock:
            cached = self._cached(key)  # another request may have made it while we waited
            if cached is not None:
                log.info("%s · hit after waiting · %.1fs · %d words", label, time.perf_counter() - started, len(cached["words"]))
                return cached
            tmp_wav = self._temp(f".{key}.", ".wav.tmp")
```

Edit 5 of 12. Replace:

```python
            # The JSON goes last: an entry counts as cached only once both files exist.
            self._write_atomically(self.cache_dir / f"{key}.json", json.dumps(result).encode())
            return result

    def _temp(self, prefix: str, suffix: str) -> Path:
```

with:

```python
            # The JSON goes last: an entry counts as cached only once both files exist.
            self._write_atomically(self.cache_dir / f"{key}.json", json.dumps(result).encode())
            log.info("%s · miss · %.1fs · %d words", label, time.perf_counter() - started, len(words))
            return result

    def warm_up(self, warm: Callable[[], None]) -> None:
        """Run `warm` (e.g. load the model) under the synthesis lock, so requests wait for it instead of racing it."""
        with self.lock:
            try:
                warm()
            except Exception as err:  # a failed warm-up only costs speed: the first request loads the model instead
                log.warning("warm-up failed: %s", err, exc_info=True)

    def _temp(self, prefix: str, suffix: str) -> Path:
```

Edit 6 of 12. Replace:

```python
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def audio_file(self, path: str) -> Path | None:
```

with:

```python
            return None
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) and isinstance(data.get("words"), list) else None

    def audio_file(self, path: str) -> Path | None:
```

Edit 7 of 12. Replace:

```python
class Handler(BaseHTTPRequestHandler):
    server: "EngineServer"

    def setup(self) -> None:
```

with:

```python
class Handler(BaseHTTPRequestHandler):
    server: "EngineServer"

    def log_message(self, format: str, *args: object) -> None:
        # Every request line (voices, audio ranges, …) at debug; the useful summaries are logged at info.
        log.debug("%s %s", self.address_string(), format % args)

    def log_error(self, format: str, *args: object) -> None:
        # Malformed requests and the like: worth seeing at the default level.
        log.warning("%s %s", self.address_string(), format % args)

    def setup(self) -> None:
```

Edit 8 of 12. Replace:

```python
                self.send_json(200, self.server.service.speak(body))
            except RequestError as err:
                self.send_json(err.status, {"error": str(err)})
            except TimeoutError:  # the client stalled mid-request: drop it quietly
```

with:

```python
                self.send_json(200, self.server.service.speak(body))
            except RequestError as err:
                (log.error if err.status >= 500 else log.warning)(
                    "speech request failed: %s %s", err.status, err, exc_info=err.status >= 500
                )
                self.send_json(err.status, {"error": str(err)})
            except TimeoutError:  # the client stalled mid-request: drop it quietly
```

Edit 9 of 12. Replace:

```python
                self.close_connection = True
            except Exception as err:  # never leave the client without an answer
                self.send_json(500, {"error": f"Speech engine error: {err}"})
```

with:

```python
                self.close_connection = True
            except Exception as err:  # never leave the client without an answer
                log.exception("speech request failed")
                self.send_json(500, {"error": f"Speech engine error: {err}"})
```

Edit 10 of 12. Replace:

```python
        return _Busy(self)

    def _exit_when_idle(self, limit: float) -> None:
        # A request still sending its headers isn't counted yet; if one lands in that instant it is cut off,
```

with:

```python
        return _Busy(self)

    def warm_up(self, warm: Callable[[], None]) -> None:
        """The service's warm-up, counted as activity: idle exit waits for it, and its clock starts after it."""
        with self.busy():
            self.service.warm_up(warm)

    def _exit_when_idle(self, limit: float) -> None:
        # A request still sending its headers isn't counted yet; if one lands in that instant it is cut off,
```

Edit 11 of 12. Replace:

```python
                idle = self._active == 0 and time.monotonic() - self._last_activity >= limit
            if idle:
                print(f"Idle for {limit:g}s; exiting.", file=sys.stderr, flush=True)
                self.shutdown()
                return
```

with:

```python
                idle = self._active == 0 and time.monotonic() - self._last_activity >= limit
            if idle:
                log.info("idle for %gs; exiting", limit)
                self.shutdown()
                return
```

Edit 12 of 12. Replace:

```python
    parser.add_argument("--idle-exit", type=positive_minutes, metavar="MINUTES", help="exit after this many idle minutes")
    parser.add_argument("--cache-dir", type=Path, default=None)
    args = parser.parse_args()

    cache_dir = args.cache_dir or default_cache_dir()
    service = SpeechService(cache_dir, read_voices(HERE / "voices.txt"), kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle)
    port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
    print(f"Voisynk speech engine on http://127.0.0.1:{port} (cache: {cache_dir})", flush=True)
    # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
```

with:

```python
    parser.add_argument("--idle-exit", type=positive_minutes, metavar="MINUTES", help="exit after this many idle minutes")
    parser.add_argument("--cache-dir", type=Path, default=None)
    parser.add_argument("--device", choices=("auto", *kokoro_engine.DEVICES), default="auto",
                        help="where the model runs (default: the Apple GPU or an NVIDIA GPU if there is one, else the CPU)")
    parser.add_argument("--no-warm-up", action="store_true", help="load the model on the first request instead of at start")
    parser.add_argument("--log-level", choices=("debug", "info", "warning"), default="info")
    args = parser.parse_args()
    logging.basicConfig(level=args.log_level.upper(), format="%(asctime)s %(levelname)-7s %(message)s", datefmt="%H:%M:%S")
    # Only at debug: torch's and Kokoro's warnings about internals on every start (dropout, weight_norm, …),
    # and the Hugging Face Hub checking the model files (a line per file, and a note about tokens).
    logging.captureWarnings(True)
    if args.log_level != "debug":
        for name in ("py.warnings", "httpx"):
            logging.getLogger(name).setLevel(logging.ERROR)
        os.environ.setdefault("HF_HUB_VERBOSITY", "error")  # the Hub sets its logger's level from this when imported
    if args.device != "auto":
        try:
            kokoro_engine.pick_device(args.device)
        except ValueError as err:
            parser.error(str(err))

    cache_dir = args.cache_dir or default_cache_dir()
    # Picked when the model loads (which logs it), so the port opens without waiting for torch.
    kokoro_engine.configure(None if args.device == "auto" else args.device)
    voices = read_voices(HERE / "voices.txt")
    service = SpeechService(cache_dir, voices, kokoro_engine.synthesize, kokoro_engine.ENGINE_VERSION)
    idle = args.idle_exit * 60 if args.idle_exit else None
    server = EngineServer(("127.0.0.1", args.port), service, idle)
    port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
    log.info("engine on http://127.0.0.1:%d · device %s · cache %s", port, args.device, cache_dir)
    if not args.no_warm_up:
        threading.Thread(target=server.warm_up, args=(lambda: kokoro_engine.warm_up(voices),), daemon=True).start()
    # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
```

- [ ] **Step 5: Run the tests**

```bash
uv run python -m unittest 2>&1 | tail -1
uv run server.py --device cuda 2>&1 | tail -1   # on a machine without an NVIDIA GPU
cd ../../..
```

Expected: `OK` (32 tests), then `server.py: error: device 'cuda' isn't available on this machine`.

- [ ] **Step 6: A console timing line on the page**

In `experiments/day3-timing/web/src/main.ts`:

Edit 1 of 3. Replace:

```ts
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Unload the Reader and clear the text: nothing old stays playable or on screen. */
function clearText(): void {
```

with:

```ts
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Milliseconds as "1.2s", for the console timing line. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Unload the Reader and clear the text: nothing old stays playable or on screen. */
function clearText(): void {
```

Edit 2 of 3. Replace:

```ts
  if (!sameText) clearText(); // new text: nothing old stays playable while this one is generated
  showStatus("Generating speech…");
  try {
    const { timeline, audio: source } = await prepareSpeech(engine, choice.source, { voice, format: choice.format });
    if (id !== requestId) return; // a newer choice was made; let it win
    render(timeline.words, timeline.speakable.source);
    spokenBox.textContent = timeline.speakable.speakable;
```

with:

```ts
  if (!sameText) clearText(); // new text: nothing old stays playable while this one is generated
  showStatus("Generating speech…");
  const started = performance.now();
  try {
    const { timeline, audio: source } = await prepareSpeech(engine, choice.source, { voice, format: choice.format });
    if (id !== requestId) return; // a newer choice was made; let it win
    const ready = performance.now();
    render(timeline.words, timeline.speakable.source);
    spokenBox.textContent = timeline.speakable.speakable;
```

Edit 3 of 3. Replace:

```ts
    showStatus("Loading audio…");
    await (sameText ? reader.replace(timeline, source) : reader.load(timeline, source));
    if (id === requestId) showStatus(null);
  } catch (err) {
    if (id === requestId) fail(message(err));
```

with:

```ts
    showStatus("Loading audio…");
    await (sameText ? reader.replace(timeline, source) : reader.load(timeline, source));
    if (id !== requestId) return; // a newer choice took over while the audio loaded
    showStatus(null);
    console.log(`speech ready in ${seconds(ready - started)} · audio loaded in ${seconds(performance.now() - ready)} (${voice})`);
  } catch (err) {
    if (id === requestId) fail(message(err));
```

```bash
npm test
npm run typecheck
```

Expected: Core `270`, experiment `2`, and the typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add adapters/speech/kokoro/kokoro_engine.py adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py experiments/day3-timing/web/src/main.ts
git commit -m "feat(engine): run Kokoro on the GPU when there is one, warm up at start, log timings"
```

---

### Task 8: Docs for the GPU, warm-up and logging

**Files:**
- Modify: `TECHNICAL_DECISION.md`, `experiments/day3-timing/FINDINGS.md`, `README.md`

- [ ] **Step 1: The decision note**

In `TECHNICAL_DECISION.md`:

Edit 1 of 2. Replace:

```markdown
| Cold start | about 8 s (imports 5.3 s, model load 2.7 s), paid on the first request that misses the cache |
| Generation speed | 0.15–0.21× real time: a 105 s text takes about 16 s |
| Memory | about 1.0 GB after the model loads (one model, shared by US and UK voices); about 2.0 GB peak during a 105 s text |
| On disk | Python environment 909 MB (torch 553 MB); model 327 MB, plus about 0.5 MB per voice |

How it stays light: the model loads lazily, results are cached on disk (a repeat takes about 1 ms and never loads the model), and `--idle-exit N` frees all of it after N idle minutes. During playback the engine only serves the finished audio file; its responses can be cached forever (the URLs are content hashes), so the browser rarely needs to ask again.

**Still to decide, in the packaging sub-project, after a short spike:** how the engine ships without a Python install.
```

with:

```markdown
| Cold start | about 8 s (imports 5.3 s, model load 2.7 s), paid on the first request that misses the cache |
| Generation speed | 0.15–0.21× real time: a 105 s text takes about 16 s |
| On the Apple GPU (MPS, warm) | 0.06–0.11× real time: the same text takes about 7 s, with identical word timings; model load about 1 s |
| Memory | about 1.0 GB after the model loads (one model, shared by US and UK voices); about 2.0 GB peak during a 105 s text |
| On disk | Python environment 909 MB (torch 553 MB); model 327 MB, plus about 0.5 MB per voice |

The engine picks the fastest device by itself (Apple GPU, then NVIDIA, then CPU; `--device` overrides) and warms up in the background at start, because the first GPU run compiles kernels and is several times slower. It logs each step with its timing to stderr (`--log-level`). Machines without a GPU stay at CPU speed, so the next sub-project, fast first audio, is designed for the CPU first.

How it stays light: the model loads once (in the start-up warm-up, or on the first miss with `--no-warm-up`), results are cached on disk (a repeat takes about 1 ms and never loads the model), and `--idle-exit N` frees all of it after N idle minutes. During playback the engine only serves the finished audio file; its responses can be cached forever (the URLs are content hashes), so the browser rarely needs to ask again.

**Still to decide, in the packaging sub-project, after a short spike:** how the engine ships without a Python install.
```

Edit 2 of 2. Replace:

```markdown
- **The webview's origin won't be the engine's.** Audio URLs are root-relative (`/api/audio/…`), the server sends no CORS headers, and it answers the browser's CORS preflight with 501. Tauri needs a proxy or custom protocol, or a CORS allowlist plus absolute audio URLs; plan it together with a `Host` allowlist against DNS rebinding. Cached JSON stores the audio URL, so a URL change needs per-response URLs or a cache-version bump.
- **Windows:** the macOS espeak workaround builds a folder of symlinks, which fails on Windows without Developer Mode, so it should run on macOS only. Windows has no SIGTERM, so exit handlers won't run there.
- **Linux:** torch pulls about 43 `nvidia-*` CUDA packages; a frozen sidecar needs the CPU-only torch index.
- **Long texts:** the 100,000-character limit means about 20 minutes of synthesis holding the one-at-a-time lock, with no cancellation. A lower limit may be wiser until segmented synthesis exists.
- Leftover temporary files from a killed engine (`.*.tmp` in the cache, `espeak-data-*` in the temp folder) are worth sweeping at startup.
```

with:

```markdown
- **The webview's origin won't be the engine's.** Audio URLs are root-relative (`/api/audio/…`), the server sends no CORS headers, and it answers the browser's CORS preflight with 501. Tauri needs a proxy or custom protocol, or a CORS allowlist plus absolute audio URLs; plan it together with a `Host` allowlist against DNS rebinding. Cached JSON stores the audio URL, so a URL change needs per-response URLs or a cache-version bump.
- **Windows:** the macOS espeak workaround builds a folder of symlinks, which fails on Windows without Developer Mode, so it should run on macOS only. Windows has no SIGTERM, so exit handlers won't run there.
- **Linux:** torch pulls about 43 `nvidia-*` CUDA packages; a frozen sidecar needs the CPU-only torch index, which gives up CUDA. Whether to ship a GPU build is part of the size decision.
- **The warm-up costs memory at start:** the model (about 1 GB) loads as soon as the engine starts, not on the first request. With the app starting the engine on demand and `--idle-exit`, that's the right trade; decide when the app starts it.
- **Long texts:** the 100,000-character limit means about 20 minutes of synthesis holding the one-at-a-time lock, with no cancellation. A lower limit may be wiser until segmented synthesis exists.
- Leftover temporary files from a killed engine (`.*.tmp` in the cache, `espeak-data-*` in the temp folder) are worth sweeping at startup.
```

- [ ] **Step 2: Findings §7f**

In `experiments/day3-timing/FINDINGS.md`:

Edit 1 of 2. Replace:

```markdown
- **Timings match the reference exactly.** All 7 samples with `af_heart`, and `long` with each of the other 5 voices: every word's text, start and end equals the pre-generated `out/` JSON (12 of 12, zero difference).
- **The audio is not bit-identical, and can't be.** Kokoro adds random noise when synthesizing, so the same sentence generated twice differs by about 10% RMS, while the length and every word timing stay identical. Comparisons should use timings and length, not samples.
- **Speed:** whole-text generation runs at 0.15–0.21× real time once the model is loaded (about 16 s for the 105 s `complex` sample). A cache hit takes about 1 ms.

**Pitfalls found:**
- misaki resets espeak's data path when Kokoro is imported, so the macOS workaround must run after `import kokoro`, or espeak exits the whole process. `kokoro_engine.py` imports Kokoro first.
- Each Kokoro `KPipeline` loads its own model by default, so a UK voice after a US one cost another load and about 330 MB more memory. The engine now shares one `KModel` across languages (a UK voice adds about 19 MB), and the timings still match the reference 12 of 12.
- Browsers need byte ranges to seek in audio, so the engine serves `Range` requests (`206`); before, Vite's static server did.
```

with:

```markdown
- **Timings match the reference exactly.** All 7 samples with `af_heart`, and `long` with each of the other 5 voices: every word's text, start and end equals the pre-generated `out/` JSON (12 of 12, zero difference).
- **The audio is not bit-identical, and can't be.** Kokoro adds random noise when synthesizing, so the same sentence generated twice differs by about 10% RMS, while the length and every word timing stay identical. Comparisons should use timings and length, not samples.
- **Speed:** whole-text generation runs at 0.15–0.21× real time on the CPU once the model is loaded (about 16 s for the 105 s `complex` sample). A cache hit takes about 1 ms.
- **On the Apple GPU (MPS) it's 2–3× faster:** 0.06–0.11× real time once warm (`complex` in about 7 s), and all 12 timing checks still match exactly. After listening, a pasted text took about 20 s on the CPU, so the engine now picks the GPU when there is one and warms up at start.
- **Logging:** the engine logs startup, model load, each language's pronunciation setup, warm-up, every synthesis (audio length, time, how many times faster than real time, first chunk) and every request (hit or miss, characters, time, words) to stderr; the page logs `speech ready in X · audio loaded in Y` per text to the console.

**Pitfalls found:**
- misaki resets espeak's data path when Kokoro is imported, so the macOS workaround must run after `import kokoro`, or espeak exits the whole process. `kokoro_engine.py` imports Kokoro first.
- Each Kokoro `KPipeline` loads its own model by default, so a UK voice after a US one cost another load and about 330 MB more memory. The engine now shares one `KModel` across languages (a UK voice adds about 19 MB), and the timings still match the reference 12 of 12.
- The first run on the Apple GPU is several times slower than later ones (it compiles kernels), and the UK pipeline is set up on first use; the start-up warm-up speaks one sentence per language to pay both before the first request.
- A cold start is mostly not the model: the imports take about 4–5 s, the model load about 1 s, and each language's pronunciation setup (spaCy, espeak) 2–7 s. The warm-up pays all of it, about 10–17 s, before the first request.
- The phonemizer warns "words count mismatch" on code-heavy text. It's harmless (the timings still match), but once the engine logs through Python's `logging` it flooded the log; its logger no longer passes records on.
- Browsers need byte ranges to seek in audio, so the engine serves `Range` requests (`206`); before, Vite's static server did.
```

Edit 2 of 2. Replace:

```markdown
**Known gaps:**
- The wait grows with length (about 15% of the audio duration); there's no streaming or first-chunk playback yet.
- The engine process dies if espeak hits a fatal error.
- The cache has no size limit.
```

with:

```markdown
**Known gaps:**
- The wait grows with length (about 15% of the audio duration on the CPU, 6–11% on the Apple GPU); there's no streaming or first-chunk playback yet. That's the next sub-project, designed CPU-first.
- The engine process dies if espeak hits a fatal error.
- The cache has no size limit.
```

- [ ] **Step 3: The README**

In `README.md`:

Replace:

````markdown
cd adapters/speech/kokoro
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run python -m unittest                    # the engine's tests (no model needed)
```
````

with:

````markdown
cd adapters/speech/kokoro
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run server.py --help                      # --device (GPU when there is one), --no-warm-up, --log-level, --idle-exit
uv run python -m unittest                    # the engine's tests (no model needed)
```
````

- [ ] **Step 4: Commit**

```bash
git add TECHNICAL_DECISION.md experiments/day3-timing/FINDINGS.md README.md
git commit -m "docs: GPU, warm-up and logging in the decision note, findings and README"
```

---

### Task 9: Verify with the real engine, and listen

Nothing in this task is committed.

- [ ] **Step 1: Start the engine with a fresh cache**

In a separate terminal, or as a background process whose output goes to a log file:

```bash
cd adapters/speech/kokoro
uv run server.py --cache-dir ../../../experiments/day3-timing/out/.verify/cache
```

Expected, on stderr:
- `HH:MM:SS INFO    engine on http://127.0.0.1:8787 · device auto · cache …`
- then the warm-up: `model loaded on mps in …s (imports included)`, a `pronunciation for language … ready` line for `a` and `b`, two `synthesized …` lines, and `warm-up done in …s` (about 10–20 s). On a machine without an Apple or NVIDIA GPU the device is `cpu`.

- [ ] **Step 2: Compare with the reference**

Create `experiments/day3-timing/out/.verify/live_check.py` (gitignored):

```python
"""Throwaway: the live engine must reproduce the pre-generated reference.

Run with the engine's Python (it needs soundfile), with the engine running on 127.0.0.1:8787:
    adapters/speech/kokoro/.venv/bin/python experiments/day3-timing/out/.verify/live_check.py
"""
import json
import time
import urllib.request
from pathlib import Path

import soundfile as sf

OUT = Path(__file__).resolve().parent.parent  # experiments/day3-timing/out
ENGINE = "http://127.0.0.1:8787"


def speak(text: str, voice: str) -> tuple[dict, float]:
    request = urllib.request.Request(
        f"{ENGINE}/api/speech",
        data=json.dumps({"text": text, "voice": voice}).encode(),
        method="POST",
        headers={"Content-Type": "application/json"},  # the engine answers 415 otherwise
    )
    start = time.perf_counter()
    with urllib.request.urlopen(request) as response:
        body = json.load(response)
    return body, time.perf_counter() - start


def frames(url: str) -> int:
    with urllib.request.urlopen(ENGINE + url) as response:
        path = OUT / ".verify" / "live.wav"
        path.write_bytes(response.read())
    return sf.info(path).frames


jobs = [(name, "af_heart") for name in ["hello", "messy", "long", "code", "complex", "blocks", "readme"]]
jobs += [("long", voice) for voice in ["af_bella", "af_nicole", "am_michael", "bf_emma", "bm_george"]]
passed = 0
for name, voice in jobs:
    reference = json.loads((OUT / f"{name}.{voice}.json").read_text())
    body, seconds = speak((OUT / "speakable" / f"{name}.txt").read_text().strip(), voice)  # trimmed, like prepareSpeech
    words_ok = body["words"] == reference["words"] and body["text"] == reference["text"]
    length_ok = frames(body["audio"]) == sf.info(OUT / reference["audio"]).frames
    passed += words_ok and length_ok
    print(f"{name}.{voice}: {seconds:5.1f}s words {'same' if words_ok else 'DIFFERENT'}, length {'same' if length_ok else 'DIFFERENT'}")
print(f"{passed}/{len(jobs)} match the reference")
_, seconds = speak((OUT / "speakable" / "long.txt").read_text().strip(), "af_heart")
print(f"repeat (cache hit): {seconds * 1000:.0f} ms")
```

```bash
adapters/speech/kokoro/.venv/bin/python experiments/day3-timing/out/.verify/live_check.py
```

Expected:
- 12 lines that each say `words same, length same`, then `12/12 match the reference`, then a cache-hit time under 100 ms.
- The first 12 requests take up to about 8 s each on the Apple GPU (about 16 s on the CPU for `complex`), and the engine logs a `miss` line for each.

The audio is **not** compared sample by sample: Kokoro adds random noise, so the same text generated twice differs slightly while every timing and the length stay identical.

- [ ] **Step 3: Idle exit**

Stop the engine (Ctrl-C), then:

```bash
cd adapters/speech/kokoro
uv run server.py --port 8788 --idle-exit 0.1 --cache-dir ../../../experiments/day3-timing/out/.verify/cache
```

Expected: the warm-up runs first (idle exit waits for it), then about 6 seconds later it logs `idle for 6s; exiting` and returns to the shell.

- [ ] **Step 4: The user listens (manual)**

Start the engine (`cd adapters/speech/kokoro && uv run server.py`), then the page (`npm run dev -w experiments/day3-timing/web`). Ask the user to check in Chrome:
- **Samples:** the Reader checklist, unchanged:
  - sync on `long`, `code`, `readme` and `complex`
  - click a word to jump and play
  - ⏮/⏭ and ←/→
  - Space
  - voice switch mid-sentence, including two quick switches
  - speed
  - Stop
  - replay after the end
- **Your text:** paste a paragraph and press "Read your text". Then paste some Markdown with a code block and choose Markdown. Switch voice mid-way: the place is kept.
- **Engine stopped:** stop the engine and reload the page. It shows "Speech engine not reachable at /api. Start it with: …", and Play does nothing. Start the engine again, then pick a sample: it works.
- **Repeats:** reading the same text and voice again starts at once (a cache hit).
- **Timing:** the browser console shows `speech ready in … · audio loaded in …` for each text, and the engine's terminal shows a `hit` or `miss` line for each request.

If anything differs, stop and debug with superpowers:systematic-debugging.
