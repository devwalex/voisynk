# Try it marks the spoken word itself — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A reading of setup's Try it sentence marks the spoken word on the sentence (in the Highlight settings' style and colour) with the panel as the bar; Settings' model line says 6 voices.

**Architecture:** Rust treats a reading of Voisynk's own window as a highlight session whose words go to the setup window (`welcome`) instead of the macOS helper. Setup finds the text in its sentence, answers through a new command (`try_it_answer`), and Rust turns the answer into the highlight states the panel already understands, so the panel doesn't change. Setup draws the marks with the panel's own `marks.ts` rules.

**Tech Stack:** Tauri 2 (Rust), React 19 + TypeScript, Vitest (static rendering, node environment, no DOM), cargo test.

Spec: `docs/superpowers/specs/2026-11-29-try-it-highlight-design.md`. Worktree: `.worktrees/try-it-highlight`, branch `feature/try-it-highlight`.

**House rules for every task:** stage files by name (never `git add -A` / `git add .`; never stage `adapters/speech/kokoro/.venv`, a symlink); no attribution or Co-Authored-By lines in commits; no Prettier or rustfmt, hand-format at about 140 columns in the files' existing style; comments in the codebase's plain, full-sentence style. Run desktop commands from `apps/desktop`, Rust from `apps/desktop/src-tauri`.

## Files

- Create `apps/desktop/src-tauri/src/try_it.rs`: the event payloads to setup and the answer → highlight states mapping (pure, tested).
- Modify `apps/desktop/src-tauri/src/lib.rs`: `mod try_it;`, the `try_it` slot in `AppState`, `start_try_it`, `try_it_answer` command, `highlight_word` forwarding, `end_highlight` telling setup, `read_selection` choosing setup for Voisynk's own window, the command count test.
- Modify `apps/desktop/src-tauri/build.rs` and `apps/desktop/src-tauri/capabilities/welcome.json`: the new command, for the setup window only.
- Modify `apps/desktop/src/reading/marks.ts` and `apps/desktop/src/reading/ReadingView.tsx`: `rangeIn` and `lines` move to `marks.ts`, shared by the panel and setup.
- Create `apps/desktop/src/welcome/tryIt.ts` (+ `tryIt.test.ts`): the sentence, finding the text in it, and the marks' state (pure).
- Create `apps/desktop/src/welcome/useTryIt.ts`: listens for Rust's events and answers.
- Modify `apps/desktop/src/welcome/TryStep.tsx`, `Setup.tsx`, `apps/desktop/src/tauri.ts`, `apps/desktop/src/app.css`: the marks on the sentence.
- Modify `apps/desktop/src/settings/models.ts`, `ModelMenu.test.tsx`: 6 voices, checked against `voices.txt`.

---

### Task 0: Worktree (done)

The worktree exists from `main` at b411b36, the helper is built (`adapters/macos`, `swift build -c release`), `adapters/speech/kokoro/.venv` is linked to the main checkout's, and `npm install` has run. Nothing to do.

---

### Task 1: The model line counts the voices offered

**Files:**
- Modify: `apps/desktop/src/settings/models.ts`
- Test: `apps/desktop/src/settings/ModelMenu.test.tsx`

- [ ] **Step 1: Write the failing test.** In `ModelMenu.test.tsx`, add the import below the existing imports, change the expected line in "describes Kokoro, the only model for now", and add a test:

```tsx
import voiceList from "../../../../adapters/speech/kokoro/voices.txt?raw";
```

```tsx
  it("describes Kokoro, the only model for now", () => {
    expect(MODELS.map((model) => model.id)).toEqual(["kokoro"]);
    expect(modelLine(MODELS[0])).toBe("Natural-sounding English voices · 6 voices · 330 MB");
  });

  it("counts the voices Voisynk offers: the engine's voices.txt", () => {
    const voices = voiceList.split("\n").filter((line) => line.replace(/#.*/, "").trim() !== "");
    expect(MODELS[0].voices).toBe(voices.length);
  });
```

- [ ] **Step 2: Run it.** `npx vitest run src/settings/ModelMenu.test.tsx` → both tests FAIL (28 is not 6). If the `?raw` import itself fails to resolve, stop and report it (don't switch to `node:fs`: the tsconfig has no Node types).

- [ ] **Step 3: Implement.** In `models.ts`:

```ts
/** The models offered: Kokoro alone for now. Choosing, downloading and removing others is its own project. `voices`: the
 * voices Voisynk offers (adapters/speech/kokoro/voices.txt, checked by a test), not all of Kokoro's. */
export const MODELS: SpeechModel[] = [{ id: "kokoro", name: "Kokoro", description: "Natural-sounding English voices", voices: 6, size: "330 MB" }];

/** The line under the menu: "Natural-sounding English voices · 6 voices · 330 MB". */
```

- [ ] **Step 4: Run.** `npx vitest run src/settings/ModelMenu.test.tsx` → PASS. `npx tsc --noEmit -p .` → no errors.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/settings/models.ts apps/desktop/src/settings/ModelMenu.test.tsx
git commit -m "fix(desktop): the model line says 6 voices, the ones Voisynk offers, checked against voices.txt"
```

---

### Task 2: Rust sends a reading of Voisynk's own window to setup

**Files:**
- Create: `apps/desktop/src-tauri/src/try_it.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs`, `apps/desktop/src-tauri/build.rs`, `apps/desktop/src-tauri/capabilities/welcome.json`

- [ ] **Step 1: Write `try_it.rs` with failing tests.** Create the file with the types, `todo!()` bodies and the tests:

```rust
//! A reading of Voisynk's own window: the helper refuses Voisynk's windows ("the text is in Voisynk itself"), so setup's
//! Try it sentence marks the spoken word itself. Rust sends setup the reading ("try-reading"), its words ("try-word") and
//! its end ("try-end"); setup answers whether the text is its sentence (try_it_answer), and the answer becomes the
//! highlight states the panel already understands. Spec: docs/superpowers/specs/2026-11-29-try-it-highlight-design.md.

use serde::Serialize;

use crate::highlight::{HighlightState, Span};

/// The reading setup is asked about: its highlight session, and how many words its text has (for the log's line).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TryItSession {
    pub session: u64,
    pub words: usize,
}

/// "try-reading": a reading of Voisynk's own window; setup answers whether `text` is in its sentence.
#[derive(Clone, Serialize)]
pub struct TryReading {
    pub session: u64,
    pub text: String,
}

/// "try-word": the spoken word and its sentence, as the panel sent them (spans in the copied text; null hides that part).
#[derive(Clone, Serialize)]
pub struct TryWord {
    pub session: u64,
    pub word: Option<Span>,
    pub sentence: Option<Span>,
}

/// "try-end": the reading's highlight ended (the panel closed, a new reading): setup clears its marks.
#[derive(Clone, Serialize)]
pub struct TryEnd {
    pub session: u64,
}

/// What the panel hears for a reading of Voisynk's own window with setup closed: as before, nothing can mark it.
pub fn in_voisynk() -> HighlightState {
    todo!()
}

/// What the panel hears once setup answered: found, the words are placed (setup marks them, with the page's selection
/// taken away) and on screen, so the bar stays; not found, they're not placed, so the panel shows in full.
pub fn answer_states(found: bool, words: usize) -> Vec<HighlightState> {
    todo!()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn found_is_placed_by_setup_and_on_screen() {
        let placed = HighlightState::Placed { way: "setup's own marks".into(), words: 15, unmatched: 0, selection: "removed".into() };
        assert_eq!(answer_states(true, 15), vec![placed, HighlightState::OnScreen]);
    }

    #[test]
    fn not_found_is_not_placed() {
        assert_eq!(answer_states(false, 15), vec![HighlightState::NotPlaced { reason: "the text isn't Try it's sentence".into() }]);
    }

    #[test]
    fn with_setup_closed_it_is_not_placed_as_before() {
        assert_eq!(in_voisynk(), HighlightState::NotPlaced { reason: "the text is in Voisynk itself".into() });
    }
}
```

`HighlightState` must derive `PartialEq` for these asserts; check `highlight.rs` (line ~29). If it doesn't, add `PartialEq` to its derive list.

In `lib.rs`, add `mod try_it;` after `mod tray_status;` (alphabetical: `tray_motion`, `tray_status`, `try_it`, `updates`).

- [ ] **Step 2: Run.** `cargo test --lib try_it` → the three tests FAIL (panic: not yet implemented).

- [ ] **Step 3: Implement the bodies.**

```rust
pub fn in_voisynk() -> HighlightState {
    HighlightState::NotPlaced { reason: "the text is in Voisynk itself".into() }
}

pub fn answer_states(found: bool, words: usize) -> Vec<HighlightState> {
    if found {
        vec![HighlightState::Placed { way: "setup's own marks".into(), words, unmatched: 0, selection: "removed".into() }, HighlightState::OnScreen]
    } else {
        vec![HighlightState::NotPlaced { reason: "the text isn't Try it's sentence".into() }]
    }
}
```

`cargo test --lib try_it` → PASS. (The panel's log line then reads "Highlight in the app: placed with setup's own marks (15 words, 0 unmatched; selection removed)".)

- [ ] **Step 4: The slot in `AppState`.** In `lib.rs`, add `use try_it::{TryEnd, TryItSession, TryReading, TryWord};` beside the other `use` lines, then after the `highlight_generation` field:

```rust
    /// The reading of Voisynk's own window whose words go to setup's Try it sentence instead of the helper (try_it.rs).
    try_it: Mutex<Option<TryItSession>>,
```

and in the `AppState` initialiser, after `highlight_generation: AtomicU64::new(0),`:

```rust
                try_it: Mutex::new(None),
```

- [ ] **Step 5: `start_try_it`, after `start_highlight`.**

```rust
/// Start highlight session `session` for a reading of Voisynk's own window (`text`): its words go to setup, which marks
/// them on its Try it sentence when the text is there, and answers (try_it_answer). With setup closed, the panel shows in
/// full, as before.
fn start_try_it(app: &AppHandle, session: u64, text: &str) {
    let open = window(app, "welcome").is_some_and(|setup| setup.is_visible().unwrap_or(false));
    if !open {
        let _ = app.emit_to("panel", "highlight-state", HighlightEvent { session, state: try_it::in_voisynk() });
        return;
    }
    *app.state::<AppState>().try_it.lock().unwrap() = Some(TryItSession { session, words: text.split_whitespace().count() });
    let _ = app.emit_to("welcome", "try-reading", TryReading { session, text: text.to_string() });
}
```

- [ ] **Step 6: `end_highlight` tells setup.** Replace its body:

```rust
fn end_highlight(app: &AppHandle) -> Option<Ending> {
    let state = app.state::<AppState>();
    state.highlight_generation.fetch_add(1, Ordering::SeqCst);
    if let Some(ended) = state.try_it.lock().unwrap().take() {
        let _ = app.emit_to("welcome", "try-end", TryEnd { session: ended.session });
    }
    let session = state.highlight.lock().unwrap().take();
    session.map(HighlightSession::end)
}
```

and add to its doc comment: "A reading marked by setup's Try it ends there too."

- [ ] **Step 7: `read_selection` chooses setup for Voisynk's own window.** In `read_selection`, replace

```rust
                if let Some(session) = session {
                    start_highlight(&app, session, |settings| start_line(&text, settings, selection.pid));
                }
```

with

```rust
                if let Some(session) = session {
                    if selection.pid == Some(std::process::id() as i32) {
                        start_try_it(&app, session, &text); // the helper refuses Voisynk's own windows
                    } else {
                        start_highlight(&app, session, |settings| start_line(&text, settings, selection.pid));
                    }
                }
```

(Check `selection.pid`'s type first: if it is `Option<i32>` this compiles as written; if it differs, compare the same way `give_front_back` does.)

- [ ] **Step 8: `highlight_word` forwards setup's words.** Replace the command:

```rust
/// The spoken word and its sentence, from the panel, for highlight session `session`: words from another reading's
/// panel, still on their way, are dropped. A reading marked by setup's Try it gets them there.
#[tauri::command]
fn highlight_word(app: AppHandle, state: State<AppState>, session: u64, word: Option<Span>, sentence: Option<Span>) {
    if state.highlight_generation.load(Ordering::SeqCst) != session {
        return;
    }
    if state.try_it.lock().unwrap().is_some_and(|reading| reading.session == session) {
        let _ = app.emit_to("welcome", "try-word", TryWord { session, word, sentence });
        return;
    }
    if let Some(current) = state.highlight.lock().unwrap().as_ref() {
        current.word(word, sentence);
    }
}
```

- [ ] **Step 9: The `try_it_answer` command, after `highlight_end`.**

```rust
/// Setup's answer for a reading of Voisynk's own window: whether the text is its Try it sentence. The panel hears it as
/// the highlight's states (try_it::answer_states); an answer about an older reading is dropped.
#[tauri::command]
fn try_it_answer(app: AppHandle, session: u64, found: bool) {
    let state = app.state::<AppState>();
    let words = {
        let mut slot = state.try_it.lock().unwrap();
        let Some(reading) = *slot else { return };
        if reading.session != session {
            return;
        }
        if !found {
            *slot = None; // nothing marks it: its words stay with the panel
        }
        reading.words
    };
    if state.highlight_generation.load(Ordering::SeqCst) != session {
        return;
    }
    for answer in try_it::answer_states(found, words) {
        let _ = app.emit_to("panel", "highlight-state", HighlightEvent { session, state: answer });
    }
}
```

Add `try_it_answer,` to `generate_handler!` after `finish_setup,`; add `"try_it_answer",` to `COMMANDS` in `build.rs` after `"finish_setup",`; add `"allow-try-it-answer"` to the end of `permissions` in `capabilities/welcome.json` (the panel gets no new permission). In the test `every_command_is_declared_in_build_rs`, change `24` to `25`.

- [ ] **Step 10: Run.** From `apps/desktop/src-tauri`: `cargo test --lib` → all pass (211 = 208 + 3). `cargo clippy --all-targets` → 0 warnings. `cargo build` → 0 warnings.

- [ ] **Step 11: Commit.**

```bash
git add apps/desktop/src-tauri/src/try_it.rs apps/desktop/src-tauri/src/lib.rs apps/desktop/src-tauri/build.rs apps/desktop/src-tauri/capabilities/welcome.json
git commit -m "feat(desktop): a reading of Voisynk's own window sends its words to setup, which answers whether it's the Try it sentence"
```

(Also stage `apps/desktop/src-tauri/src/highlight.rs` if Step 1 added `PartialEq`.)

---

### Task 3: The marks' logic, shared and tested

**Files:**
- Modify: `apps/desktop/src/reading/marks.ts`, `apps/desktop/src/reading/ReadingView.tsx`
- Create: `apps/desktop/src/welcome/tryIt.ts`, `apps/desktop/src/welcome/tryIt.test.ts`

- [ ] **Step 1: Move `rangeIn` and `lines` to `marks.ts`.** Cut both functions (with their doc comments) from `ReadingView.tsx` and paste them at the end of `marks.ts`, exported, typed with a plain span so `marks.ts` needs no new import:

```ts
/** `range` of the text node in `box` (its first child), as the page's Range, or null. Never throws. */
export function rangeIn(box: HTMLElement | null, range: { start: number; end: number } | null): Range | null {
  const node = box?.firstChild;
  if (!range || !(node instanceof Text) || range.end > node.length) return null;
  const dom = new Range();
  dom.setStart(node, range.start);
  dom.setEnd(node, range.end);
  return dom;
}

/** The boxes of `range`'s lines, without the empty ones a line break leaves. */
export function lines(range: Range | null): DOMRect[] {
  return range ? Array.from(range.getClientRects()).filter((rect) => rect.width > 0) : [];
}
```

In `ReadingView.tsx`, import them: `import { DEFAULT_HIGHLIGHT, inText, lines, rangeIn, sentenceMark, trimmed, wordMark, type Box } from "./marks";`. If `TextRange` is then unused in `ReadingView.tsx`, keep it only if other code there uses it (it does: `clicked` state). Run `npx tsc --noEmit -p .` and `npx vitest run` → no errors, all pass (nothing else changed).

- [ ] **Step 2: Write `tryIt.test.ts` (failing).**

```ts
import { describe, expect, it } from "vitest";
import { locate, NO_MARKS, onEnd, onReading, onWord, SAMPLE, shift } from "./tryIt";

describe("finding the read text in the Try it sentence", () => {
  it("finds the whole sentence at its start", () => {
    expect(locate(SAMPLE, SAMPLE)).toBe(0);
  });

  it("finds part of it", () => {
    expect(locate(SAMPLE, "any text you select")).toBe(SAMPLE.indexOf("any text you select"));
  });

  it("counts spaces and line breaks at the ends, as the spans do", () => {
    // The copied text's offset 0 is the space before "reads", so the spans shift by one less.
    expect(locate(SAMPLE, " reads any\n")).toBe(SAMPLE.indexOf("reads") - 1);
  });

  it("isn't found when the text isn't in the sentence, or is only spaces", () => {
    expect(locate(SAMPLE, "Try it")).toBeNull();
    expect(locate(SAMPLE, "  \n")).toBeNull();
  });
});

describe("shifting a span into the sentence", () => {
  it("adds the offset", () => {
    expect(shift({ start: 0, end: 5 }, 8, 85)).toEqual({ start: 8, end: 13 });
  });

  it("keeps it inside the sentence, and drops what's left empty", () => {
    expect(shift({ start: 0, end: 3 }, -1, 85)).toEqual({ start: 0, end: 2 });
    expect(shift({ start: 84, end: 90 }, 0, 85)).toEqual({ start: 84, end: 85 });
    expect(shift({ start: 0, end: 1 }, -1, 85)).toBeNull();
    expect(shift(null, 4, 85)).toBeNull();
  });
});

describe("the marks' state", () => {
  const reading = { session: 7, text: "any text you select" };
  const at = SAMPLE.indexOf("any text you select");

  it("follows a reading of the sentence while the step shows", () => {
    const marks = onReading(reading, true);
    expect(marks).toEqual({ session: 7, offset: at, word: null, sentence: null });
    expect(onWord(marks, { session: 7, word: { start: 4, end: 8 }, sentence: { start: 0, end: 19 } })).toEqual({
      session: 7,
      offset: at,
      word: { start: at + 4, end: at + 8 },
      sentence: { start: at, end: at + 19 },
    });
  });

  it("follows nothing when the text isn't the sentence, or the step isn't showing", () => {
    expect(onReading({ session: 7, text: "Try it" }, true)).toEqual(NO_MARKS);
    expect(onReading(reading, false)).toEqual(NO_MARKS);
  });

  it("ignores another reading's words and end", () => {
    const marks = onReading(reading, true);
    expect(onWord(marks, { session: 8, word: { start: 0, end: 3 }, sentence: null })).toBe(marks);
    expect(onEnd(marks, { session: 8 })).toBe(marks);
  });

  it("hides a part sent as null, and clears at its end", () => {
    const marks = onWord(onReading(reading, true), { session: 7, word: { start: 4, end: 8 }, sentence: { start: 0, end: 19 } });
    expect(onWord(marks, { session: 7, word: null, sentence: null })).toMatchObject({ word: null, sentence: null });
    expect(onEnd(marks, { session: 7 })).toEqual(NO_MARKS);
  });
});
```

`npx vitest run src/welcome/tryIt.test.ts` → FAIL (no module `./tryIt`).

- [ ] **Step 3: Write `tryIt.ts`.**

```ts
// Setup's Try it sentence, and the marks it lays on it for a reading of Voisynk's own window (spec:
// docs/superpowers/specs/2026-11-29-try-it-highlight-design.md). Rust sends the reading ("try-reading"), setup answers
// whether the text is in its sentence, then Rust sends each spoken word ("try-word") until the end ("try-end"). Pure:
// useTryIt.ts listens and answers, TryStep.tsx draws.
import type { Span } from "../tauri";

/** The sentence Try it asks to select and read. */
export const SAMPLE = "Voisynk reads any text you select, in any app, and highlights each word as it speaks.";

/** "try-reading": a reading of Voisynk's own window, and its highlight session. */
export interface TryReading {
  session: number;
  text: string;
}

/** "try-word": the spoken word and its sentence, as spans in the copied text; null hides that part. */
export interface TryWord {
  session: number;
  word: Span | null;
  sentence: Span | null;
}

/** "try-end": the reading's highlight ended. */
export interface TryEnd {
  session: number;
}

/** What setup marks: the reading it follows (null: none), where the copied text's offset 0 falls in the sentence, and
 * the word and its sentence as spans in the sentence. */
export interface TryMarks {
  session: number | null;
  offset: number;
  word: Span | null;
  sentence: Span | null;
}

export const NO_MARKS: TryMarks = { session: null, offset: 0, word: null, sentence: null };

/** Where the copied text's offset 0 falls in `sample`: `text` without the spaces and line breaks at its ends is looked
 * for (its first place), and the spaces before it count back. Null when it isn't there, or `text` is only spaces. */
export function locate(sample: string, text: string): number | null {
  const core = text.trim();
  if (!core) return null;
  const at = sample.indexOf(core);
  return at < 0 ? null : at - (text.length - text.trimStart().length);
}

/** `span` of the copied text as a span of the sentence (`length` long): moved by `offset`, kept inside it; null when
 * nothing of it is left. */
export function shift(span: Span | null, offset: number, length: number = SAMPLE.length): Span | null {
  if (!span) return null;
  const start = Math.max(0, span.start + offset);
  const end = Math.min(length, span.end + offset);
  return start < end ? { start, end } : null;
}

/** A new reading of Voisynk's own window: followed when the Try it step shows (`active`) and its text is in the
 * sentence. Setup answers "found" when the result follows it (`session` isn't null). */
export function onReading(reading: TryReading, active: boolean): TryMarks {
  const offset = active ? locate(SAMPLE, reading.text) : null;
  return offset === null ? NO_MARKS : { session: reading.session, offset, word: null, sentence: null };
}

/** A spoken word: the followed reading's moves the marks; another reading's is ignored. */
export function onWord(marks: TryMarks, word: TryWord): TryMarks {
  if (marks.session !== word.session) return marks;
  return { ...marks, word: shift(word.word, marks.offset), sentence: shift(word.sentence, marks.offset) };
}

/** A reading's end: the followed reading's clears the marks. */
export function onEnd(marks: TryMarks, end: TryEnd): TryMarks {
  return marks.session === end.session ? NO_MARKS : marks;
}
```

- [ ] **Step 4: Run.** `npx vitest run src/welcome/tryIt.test.ts` → PASS. `npx tsc --noEmit -p .` → no errors.

- [ ] **Step 5: Commit.**

```bash
git add apps/desktop/src/reading/marks.ts apps/desktop/src/reading/ReadingView.tsx apps/desktop/src/welcome/tryIt.ts apps/desktop/src/welcome/tryIt.test.ts
git commit -m "feat(desktop): finding a reading in the Try it sentence, and the marks' state; the panel's range helpers shared in marks.ts"
```

---

### Task 4: Setup marks the sentence

**Files:**
- Create: `apps/desktop/src/welcome/useTryIt.ts`
- Modify: `apps/desktop/src/tauri.ts`, `apps/desktop/src/welcome/TryStep.tsx`, `apps/desktop/src/welcome/Setup.tsx`, `apps/desktop/src/app.css`
- Test: `apps/desktop/src/welcome/TryStep.test.tsx`

- [ ] **Step 1: The command.** In `tauri.ts`, in `commands`, after `highlightEnd`:

```ts
  /** Setup's answer for a reading of Voisynk's own window ("try-reading" `session`): whether the text is its Try it sentence. */
  tryItAnswer: (session: number, found: boolean) => invoke<void>("try_it_answer", { session, found }),
```

- [ ] **Step 2: `useTryIt.ts`.**

```ts
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { commands, logDetail, message } from "../tauri";
import { NO_MARKS, onEnd, onReading, onWord, type TryEnd, type TryMarks, type TryReading, type TryWord } from "./tryIt";

/** What Try it marks on its sentence for a reading of Voisynk's own window (tryIt.ts). Every reading gets an answer,
 * also while another step shows (`active` false: not found), so the panel never waits for one. A found reading takes
 * the page's selection away, so its blue doesn't mix with the mark. */
export function useTryIt(active: boolean): TryMarks {
  const [marks, setMarks] = useState<TryMarks>(NO_MARKS);
  // Read by the listeners, which are set up once.
  const latest = useRef({ active, marks });
  latest.current.active = active;
  const update = (next: TryMarks) => {
    latest.current.marks = next;
    setMarks(next);
  };

  useEffect(() => {
    const stops = [
      listen<TryReading>("try-reading", ({ payload }) => {
        const next = onReading(payload, latest.current.active);
        update(next);
        const found = next.session !== null;
        if (found) window.getSelection()?.removeAllRanges();
        void commands.tryItAnswer(payload.session, found).catch((err) => logDetail(`Couldn't answer for Try it: ${message(err)}`));
      }),
      listen<TryWord>("try-word", ({ payload }) => update(onWord(latest.current.marks, payload))),
      listen<TryEnd>("try-end", ({ payload }) => update(onEnd(latest.current.marks, payload))),
    ];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  return marks;
}
```

- [ ] **Step 3: Write the failing TryStep test.** In `TryStep.test.tsx`, add the imports and update the two existing renders to pass the new props, then add a test:

```tsx
import { DEFAULT_HIGHLIGHT } from "../reading/marks";
import { NO_MARKS, SAMPLE } from "./tryIt";
```

Existing renders become `<TryStep engine={ready} shortcut="Alt+Space" taken={false} readings={0} highlight={DEFAULT_HIGHLIGHT} marks={NO_MARKS} />` (and the same with `taken`). New test:

```tsx
  it("shows the sentence as the text its marks are measured in: its first child", () => {
    const html = renderToStaticMarkup(<TryStep engine={ready} shortcut="Alt+Space" taken={false} readings={0} highlight={DEFAULT_HIGHLIGHT} marks={NO_MARKS} />);
    expect(html).toContain(`<p class="setup-sample">${SAMPLE}</p>`);
  });
```

`npx vitest run src/welcome/TryStep.test.tsx` → FAIL (TypeScript props / the sentence still defined in TryStep is fine, but `highlight`/`marks` props don't exist yet: tsc errors; vitest may still pass the markup check — run `npx tsc --noEmit -p .` to see the failure).

- [ ] **Step 4: TryStep draws the marks.** In `TryStep.tsx`:
  - Remove `const SAMPLE = …` and import it: `import { SAMPLE, type TryMarks } from "./tryIt";`.
  - Imports: `import { useLayoutEffect, useRef, useState } from "react";`, `import type { EngineStatus, HighlightSettings } from "../tauri";`, `import { inText, lines, rangeIn, sentenceMark, trimmed, wordMark, type Box } from "../reading/marks";`.
  - Props: add `highlight, marks` with types `highlight: HighlightSettings; marks: TryMarks`, and add to the doc comment: "A reading of the sentence itself is marked on it (`marks`, in the Highlight settings' style and colour), as the highlight in an app is."
  - Inside the component, before `return`:

```tsx
  const sample = useRef<HTMLParagraphElement>(null);
  const [boxes, setBoxes] = useState<{ word: Box[]; sentence: Box[] }>({ word: [], sentence: [] });
  useLayoutEffect(() => {
    const box = sample.current;
    if (!box) return;
    // Marks sit inside the sentence's border, at its padding box's corner.
    const rect = box.getBoundingClientRect();
    const origin = { left: rect.left + box.clientLeft, top: rect.top + box.clientTop };
    const place = (line: DOMRect) => inText(line, origin, { left: 0, top: 0 });
    const word = lines(rangeIn(box, marks.word && trimmed(SAMPLE, marks.word))).map(place);
    const sentence = lines(rangeIn(box, marks.sentence)).map(place);
    setBoxes({ word, sentence });
    // Keyed on the spans' ends, not the objects.
  }, [marks.word?.start, marks.word?.end, marks.sentence?.start, marks.sentence?.end]);
```

  - Replace the sentence paragraph with:

```tsx
      <p className={ready ? "setup-sample" : "setup-sample waiting"} ref={sample}>
        {SAMPLE}
        {boxes.sentence.map((line, i) => {
          const style = sentenceMark(highlight, line);
          return style && <span key={i} className="text-mark" style={style} aria-hidden="true" />;
        })}
        {boxes.word.map((line, i) => (
          <span key={`word-${i}`} className="text-mark" style={wordMark(highlight, line)} aria-hidden="true" />
        ))}
      </p>
```

- [ ] **Step 5: CSS.** In `app.css`, the `.setup-sample` rule gets `position: relative; isolation: isolate;` (so `.text-mark`, absolute at z-index −1, lies behind the text and above the box's background, as in the panel):

```css
.setup-sample { position: relative; isolation: isolate; background: var(--group); border: 1px solid var(--line); border-radius: 9px; padding: 14px 16px; font-size: 17px; line-height: 1.55; margin: 12px 0; }
```

- [ ] **Step 6: Setup wires it.** In `Setup.tsx`: `import { useTryIt } from "./useTryIt";` and `import { DEFAULT_HIGHLIGHT } from "../reading/marks";`; after `const step = STEPS[index];`:

```tsx
  // A reading of the Try it sentence is marked on it; asked while another step shows, it's not found.
  const tryMarks = useTryIt(step === "try");
```

and pass to `TryStep`: `highlight={settings?.highlight ?? DEFAULT_HIGHLIGHT}` and `marks={tryMarks}`.

- [ ] **Step 7: Run.** From `apps/desktop`: `npx tsc --noEmit -p .` → no errors; `npx vitest run` → all pass.

- [ ] **Step 8: Commit.**

```bash
git add apps/desktop/src/tauri.ts apps/desktop/src/welcome/useTryIt.ts apps/desktop/src/welcome/TryStep.tsx apps/desktop/src/welcome/TryStep.test.tsx apps/desktop/src/welcome/Setup.tsx apps/desktop/src/app.css
git commit -m "feat(desktop): setup's Try it marks the spoken word on its sentence, in the Highlight settings' style and colour"
```

---

### Task 5: Build check and the Mac check

- [ ] **Step 1:** From `apps/desktop/src-tauri`: `cargo test --lib`, `cargo clippy --all-targets` (0 warnings), `cargo build` (0 warnings). From `apps/desktop`: `npx tsc --noEmit -p .`, `npx vitest run`.
- [ ] **Step 2: The user's Mac check** (controller asks; set `"setup": "started"` in `~/Library/Application Support/dev.voisynk.desktop/settings.json` while Voisynk Dev is quit, then `npm run tauri dev` from the worktree):
  - Try it: select the whole sentence, press the shortcut: blue selection gone, word marked as spoken, band per the setting, the bar in the chosen corner; it closes after the end and the marks go.
  - Each style (fill, underline, outline) and colour, changed in Settings during setup; band off.
  - Part of the sentence selected; the title selected (full panel, no marks); the highlight in the app off (full panel, no marks).
  - A reading in another app is unchanged; Settings' Voice tab says "6 voices".

### Task 6: Docs (after the Mac check)

**Files:** `docs/superpowers/specs/2026-11-29-try-it-highlight-design.md` (status), `TECHNICAL_DECISION.md` (new §39 after §38; its "Still open" without "Try it marking the spoken word itself").

- [ ] **Step 1:** Spec status → `Built (plan docs/superpowers/plans/2026-11-29-try-it-highlight.md, decision log §39).`
- [ ] **Step 2:** §39 in the style of §38: why (the helper refuses Voisynk's windows; reported 2026-11-20), option 1 and the bar (the user's choices), how it works (the session to setup, the answer, the panel unchanged), the model line (6 of Kokoro's 28 English voices, and why those six: the best-rated of each accent and gender), what the Mac check found, "Still open".
- [ ] **Step 3:** Commit both, staged by name: `docs: decision log §39, Try it marks the spoken word itself`.
