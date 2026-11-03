# Reading Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A reading whose audio was cleared carries on by itself; a new reading or a click ahead waits less; long sentences aren't broken at a plain space; Chrome's "￼" and dots or squares between words aren't spoken; the engine is ready sooner after launch.

**Architecture:** Core's speech document gains `remake(offset)`, and the Reader calls it when a piece's audio fails, then waits for the piece as for any unmade text. Core's piece rules change (250-character pieces, clause-only cuts). The Kokoro engine gives each audio file an address of its own (`?made=`), warms up one language at a time starting with `--voice`'s, and the desktop app passes Settings' voice as `--voice`.

**Tech Stack:** TypeScript (Vitest) in `core`; Python (unittest) in `adapters/speech/kokoro`; Rust (Tauri v2) in `apps/desktop/src-tauri`.

**Spec:** `docs/superpowers/specs/2026-11-03-reading-quality-design.md`.

**Prototyped:** every task's code was built and its tests run in a scratch clone before this plan was written; the patches below are that code, and applying them in order to a fresh copy reproduces it exactly (checked). The counts it gives: Core 339 → 341 → 344 → 346 → 349, engine 101 → 102 → 105, Rust 94 → 95; desktop 66 and browser 19 unchanged. With the prototype's engine run live (`--voice af_heart`), "warm-up done" came once US English was ready and UK English followed as its own step.

**How the patches apply:** each is a complete `git diff` (file headers included), applied from the worktree's root on top of the previous task's commit. Each task's tests go in first (Step 1) and its code second (Step 3).

**Commits:** no Co-Authored-By or any other attribution line.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `core/src/speech/pieces.ts` | MAX_PIECE 250, LONG_SENTENCE 400; where a long sentence is cut. |
| `core/src/text/speakable/scan.ts` | U+FFFC dropped; ▪ ■ □ · between blanks read as a full stop. |
| `core/src/speech/types.ts`, `core/src/speech/document.ts` | `SpeechDocument.remake(offset)`. |
| `core/src/reader/reader.ts` | A piece whose audio fails is made again once, then played on from the same place. |
| `core/src/reader/fakeDocument.ts` | The test document's `remake` (and `remakes`). |
| `adapters/speech/kokoro/server.py` | `?made=` audio addresses; warm-up steps under the lock one at a time; `--voice`, `chosen_voice`. |
| `adapters/speech/kokoro/kokoro_engine.py` | `warm_up_steps(voices, first)`. |
| `apps/desktop/src-tauri/src/engine.rs`, `lib.rs` | `Engine::set_voice`; `--voice` in the engine command; set at launch and on a Settings change. |

---

### Task 0: Set up the worktree

- [ ] **Step 1: Create the worktree and branch**

```bash
cd /Users/usmansalami/projects/voisynk
git worktree add .worktrees/reading-quality -b feature/reading-quality
cd .worktrees/reading-quality
npm install --offline
ln -s /Users/usmansalami/projects/voisynk/adapters/speech/kokoro/.venv adapters/speech/kokoro/.venv
```

The engine's `.venv` is gitignored and holds Kokoro and torch (several GB), so the worktree links to the main checkout's.

- [ ] **Step 2: Record the baseline**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests ")
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -1)
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep "test result" | head -1)
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests ")
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
```

Expected: Core `339 passed`; engine `OK` (101 tests); Rust `94 passed`; desktop `66 passed`; browser `19 passed`.

---

### Task 1: Pieces of at most 250 characters, cut only after a clause

**Files:**
- Test: `core/src/speech/document.test.ts`
- Test: `core/src/speech/pieces.test.ts`
- Modify: `core/src/speech/pieces.ts`

Pieces now grow 100 → 200 → 250 (MAX_PIECE was 400), so a new reading or a click ahead waits about 1 s for the piece in flight instead of 1.7 s. A sentence longer than its piece is cut after its last clause end (`,` `;` `:` `—` before a space) within the limit, as before; else after its first clause end past the limit, else kept whole, all within LONG_SENTENCE (400); only a longer sentence with no clause end is cut at its last space within 400. The document tests change only in their expected sizes.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task1-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task1-tests.patch`, or make the changes by hand:

````diff
diff --git a/core/src/speech/document.test.ts b/core/src/speech/document.test.ts
index 174ac42..93c92a3 100644
--- a/core/src/speech/document.test.ts
+++ b/core/src/speech/document.test.ts
@@ -72,7 +72,7 @@ describe("createSpeechDocument", () => {
     expect(document.voice).toBe("af_heart");
   });
 
-  it("asks for one piece at a time, in order, each run growing 100, 200, then 400 characters", async () => {
+  it("asks for one piece at a time, in order, each run growing 100, 200, then 250 characters", async () => {
     const fake = fakeEngine();
     const document = createSpeechDocument(fake.engine, sentences(40, 50), { voice: "af_heart" });
     expect(fake.pending.length).toBe(0); // it starts once the current task is done
@@ -81,7 +81,7 @@ describe("createSpeechDocument", () => {
     await fake.answer();
     expect(fake.pending.length).toBe(1);
     await fake.answerAll();
-    expect(fake.asked.map((text) => text.length + 1)).toEqual([100, 200, 400, 400, 400, 400, 100]);
+    expect(fake.asked.map((text) => text.length + 1)).toEqual([100, 200, 250, 250, 250, 250, 250, 250, 200]);
     expect(document.status()).toBe("done");
   });
 
@@ -128,18 +128,21 @@ describe("createSpeechDocument", () => {
     await fake.answer(); // [500, 600)
     await fake.answer(); // [600, 800)
     await fake.answer(); // [800, 1000)
-    await fake.answer(); // the gap [100, 500), at 400
+    await fake.answer(); // the gap [100, 500), at 250
+    await fake.answer();
     expect(fake.asked.map((t) => [text.indexOf(t), t.length + 1])).toEqual([
       [0, 100],
       [500, 100],
       [600, 200],
       [800, 200],
-      [100, 400],
+      [100, 250],
+      [350, 150],
     ]);
     expect(document.status()).toBe("done");
     expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
       [0, 100],
-      [100, 500],
+      [100, 350],
+      [350, 500],
       [500, 600],
       [600, 800],
       [800, 999], // the text ends before its trailing space
@@ -217,7 +220,7 @@ describe("createSpeechDocument", () => {
     await fake.answer(); // [0, 100); [100, 300) in flight
     document.need(150);
     await fake.answer();
-    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([300, 400]);
+    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([300, 250]);
   });
 
   it("keeps filling gaps at full size after a short gap piece", async () => {
@@ -233,7 +236,7 @@ describe("createSpeechDocument", () => {
     await fake.answerAll();
     const asked = fake.asked.map((t) => [text.indexOf(t), t.length + 1]);
     expect(asked).toContainEqual([100, 150]); // a gap piece cut short by the made piece after it
-    expect(asked).toContainEqual([550, 400]); // the next gap still gets full-size pieces
+    expect(asked).toContainEqual([550, 250]); // the next gap still gets full-size pieces
     expect(document.status()).toBe("done");
   });
 
diff --git a/core/src/speech/pieces.test.ts b/core/src/speech/pieces.test.ts
index cf6c30b..d5767a0 100644
--- a/core/src/speech/pieces.test.ts
+++ b/core/src/speech/pieces.test.ts
@@ -1,6 +1,6 @@
 import { describe, expect, it } from "vitest";
 import { sentenceBoundaries } from "../text/sentences";
-import { cutPiece, FIRST_PIECE, MAX_PIECE, nextSize } from "./pieces";
+import { cutPiece, FIRST_PIECE, LONG_SENTENCE, MAX_PIECE, nextSize } from "./pieces";
 
 /** A run's size rule: FIRST_PIECE, then nextSize of the piece before. */
 const runSize = (previous: string | null) => (previous === null ? FIRST_PIECE : nextSize(previous.length));
@@ -24,9 +24,9 @@ function sentences(n: number, length: number): string {
 }
 
 describe("piece sizes", () => {
-  it("start at 100 and allow twice the previous piece, between 100 and 400", () => {
-    expect([FIRST_PIECE, MAX_PIECE]).toEqual([100, 400]);
-    expect([4, 60, 150, 300].map(nextSize)).toEqual([100, 120, 300, 400]);
+  it("start at 100 and allow twice the previous piece, between 100 and 250; a sentence may run to 400", () => {
+    expect([FIRST_PIECE, MAX_PIECE, LONG_SENTENCE]).toEqual([100, 250, 400]);
+    expect([4, 60, 120, 300].map(nextSize)).toEqual([100, 120, 240, 250]);
   });
 });
 
@@ -35,9 +35,9 @@ describe("cutPiece", () => {
     expect(cutAll("One two. Three four. Five six.", () => 21)).toEqual(["One two. Three four. ", "Five six."]);
   });
 
-  it("grows the pieces of a run: 100, 200, then 400 characters", () => {
+  it("grows the pieces of a run: 100, 200, then 250 characters", () => {
     const pieces = cutAll(sentences(40, 50));
-    expect(pieces.map((p) => p.length)).toEqual([100, 200, 400, 400, 400, 400, 100]);
+    expect(pieces.map((p) => p.length)).toEqual([100, 200, 250, 250, 250, 250, 250, 250, 200]);
   });
 
   it("takes everything left when it fits", () => {
@@ -45,8 +45,8 @@ describe("cutPiece", () => {
   });
 
   it("grows from the piece before: after a short heading, a long sentence is cut within 100, then within twice that", () => {
-    const pieces = cutAll(`Hi.\n${"word ".repeat(80)}end.`);
-    expect(pieces.map((p) => p.length)).toEqual([4, 99, 195, 110]); // 195: the last space within 2 × 99
+    const pieces = cutAll(`Hi.\n${"word word, ".repeat(40)}end.`);
+    expect(pieces.map((p) => p.length)).toEqual([4, 98, 187, 159]); // each cut after the last clause that fits
   });
 
   it("cuts a long sentence after its last clause that fits", () => {
@@ -58,15 +58,25 @@ describe("cutPiece", () => {
     ]);
   });
 
-  it("cuts a long sentence with no clause at the last space that fits", () => {
-    expect(cutAll("aaa bbb ccc ddd eee.", () => 10)).toEqual(["aaa bbb", " ccc ddd", " eee."]);
+  it("cuts a long sentence after its first clause past the size when none fits", () => {
+    expect(cutAll("aaa bbb ccc ddd, eee fff.", () => 10)).toEqual(["aaa bbb ccc ddd,", " eee fff."]);
+  });
+
+  it("keeps a long sentence with no clause whole, never cutting it at a plain space", () => {
+    expect(cutAll("aaa bbb ccc ddd eee. Next.", () => 10)).toEqual(["aaa bbb ccc ddd eee. ", "Next."]);
+  });
+
+  it("cuts a sentence over 400 characters with no clause at its last space within 400", () => {
+    const pieces = cutAll(`${"word ".repeat(100)}end.`, () => 100);
+    expect(pieces.map((p) => p.length)).toEqual([399, 105]);
   });
 
   it("cuts after a dash, but never inside a number or at a no-break space", () => {
     const dash = "one part — and another part going on. End.";
     expect(dash.slice(0, cutPiece(dash, sentenceBoundaries(dash), 0, dash.length, 12))).toBe("one part —");
-    expect(cutAll("Pay 3,000 now.", () => 8)).toEqual(["Pay", " 3,000", " now."]);
-    expect(cutAll("aaaa 10\u00A0km bbbb.", () => 9)).toEqual(["aaaa", " 10\u00A0km", " bbbb."]);
+    expect(cutAll("Pay 3,000 now and more, then.", () => 8)).toEqual(["Pay 3,000 now and more,", " then."]);
+    const km = `${"w".repeat(396)} 10\u00A0km bbbb.`;
+    expect(cutAll(km, () => 100).map((p) => p.length)).toEqual([396, 12]);
   });
 
   it("takes a whole sentence that has no clause or space", () => {
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  10 failed | 331 passed (341)` (the new rules and sizes), `tsc ok`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task1-code.patch` and apply it with `git apply /tmp/4d-task1-code.patch`, or make the changes by hand:

````diff
diff --git a/core/src/speech/pieces.ts b/core/src/speech/pieces.ts
index 282c020..dc8eb89 100644
--- a/core/src/speech/pieces.ts
+++ b/core/src/speech/pieces.ts
@@ -2,11 +2,16 @@ import { firstNot } from "../search";
 
 /**
  * Piece sizes, in characters of speakable text. A run starts with a piece of at most FIRST_PIECE (about
- * 7 s of audio: 1–1.5 s of CPU), so reading starts fast. MAX_PIECE bounds how long a new text or voice
- * can wait behind a piece the engine has already started.
+ * 7 s of audio: 1–1.5 s of CPU), so reading starts fast. MAX_PIECE bounds how long a new text or voice,
+ * or a click ahead, waits behind a piece the engine has already started (about 1 s on an Apple GPU).
  */
 export const FIRST_PIECE = 100;
-export const MAX_PIECE = 400;
+export const MAX_PIECE = 250;
+/**
+ * A sentence longer than its piece is cut only after a clause (, ; : —), or kept whole, within this many
+ * characters: a cut at a plain space breaks the sentence where a speaker wouldn't pause.
+ */
+export const LONG_SENTENCE = 400;
 
 /**
  * The size limit for the piece after one of `length` characters: twice as long at most, so making it
@@ -39,20 +44,30 @@ function cutOnce(text: string, boundaries: readonly number[], from: number, to:
   const after = firstAfter(boundaries, from);
   const fits = firstAfter(boundaries, limit) - 1;
   if (fits >= after) return boundaries[fits];
-  // One sentence longer than the limit: cut after a clause, else at a space, else take the whole sentence.
+  // One sentence longer than the limit: cut after its last clause within the limit, else after its first clause
+  // past it, else take it whole, all within LONG_SENTENCE; only a longer one with no clause is cut at a space.
+  const sentenceEnd = Math.min(boundaries[after] ?? to, to);
+  const longest = Math.min(from + LONG_SENTENCE, to);
+  const isClauseEnd = (i: number) => CLAUSE_END.has(text[i]) && BREAK.test(text[i + 1]);
   for (let i = limit - 1; i > from; i--) {
-    if (CLAUSE_END.has(text[i]) && BREAK.test(text[i + 1])) return i + 1;
+    if (isClauseEnd(i)) return i + 1;
+  }
+  for (let i = limit; i < Math.min(sentenceEnd, longest); i++) {
+    if (isClauseEnd(i)) return i + 1;
   }
-  for (let i = limit; i > from; i--) {
+  if (sentenceEnd <= longest) return sentenceEnd;
+  for (let i = longest; i > from; i--) {
     if (BREAK.test(text[i])) return i;
   }
-  return Math.min(boundaries[after] ?? to, to);
+  return sentenceEnd;
 }
 
 /**
  * Where a piece starting at `from` ends, never past `to`: as many whole sentences as fit in `size`
- * characters (at least one); inside a sentence longer than that, after the last clause (, ; : —) or at
- * the last space that fits. A piece always has something to say, and when what would be left before
+ * characters (at least one). A sentence longer than that is cut after its last clause (, ; : —) that
+ * fits, else after its first clause past `size`, else kept whole, within LONG_SENTENCE characters; only
+ * a longer sentence with no clause is cut, at its last space within LONG_SENTENCE. A piece always has
+ * something to say, and when what would be left before
  * `to` has nothing to say, the piece takes it too. `boundaries` come from `sentenceBoundaries(text)`.
  */
 export function cutPiece(text: string, boundaries: readonly number[], from: number, to: number, size: number): number {
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  341 passed (341)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add core/src/speech/document.test.ts core/src/speech/pieces.test.ts core/src/speech/pieces.ts
git commit -m "feat(core): pieces of at most 250 characters; a long sentence is cut only after a clause, or kept whole"
```

---
### Task 2: Not speaking Chrome's object mark, or squares and dots between words

**Files:**
- Test: `core/src/text/speakable/build.test.ts`
- Modify: `core/src/text/speakable/scan.ts`

In `scanProse`: U+FFFC (where an image or icon sat in text copied from Chrome) is dropped wherever it is; ▪ ■ □ and "·" between blanks join the round bullets that are read as a full stop. A "·" not between blanks ("e·mail") is left alone.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task2-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task2-tests.patch`, or make the changes by hand:

````diff
diff --git a/core/src/text/speakable/build.test.ts b/core/src/text/speakable/build.test.ts
index 8331eea..ab23e53 100644
--- a/core/src/text/speakable/build.test.ts
+++ b/core/src/text/speakable/build.test.ts
@@ -97,6 +97,23 @@ describe("toSpeakable: bullets in plain text", () => {
     expect(spoken("Add units • Merge branch • Refactor")).toBe("Add units . Merge branch . Refactor");
   });
 
+  it("turns a square or a middle dot between blanks into a full stop too", () => {
+    expect(spoken("Home · About ▪ News ■ Sport □ More")).toBe("Home . About . News . Sport . More");
+  });
+
+  it("leaves a middle dot that isn't between blanks alone", () => {
+    expect(spoken("e·mail and 5·3")).toBe("e·mail and 5·3");
+  });
+
+  it("drops the object replacement character Chrome copies where an image was", () => {
+    const st = toSpeakable("\uFFFC Title\nSee \uFFFC here");
+    expect(st.speakable).toBe(" Title\nSee  here");
+    expect(findViolation(st)).toBeNull();
+    const at = st.speakable.indexOf("Title");
+    const segment = st.segments.find((s) => s.spokenStart <= at && at < s.spokenEnd);
+    expect(segment && segment.sourceStart + (at - segment.spokenStart)).toBe(2);
+  });
+
   it("leaves a dash inside a line alone, and markers not followed by a space", () => {
     expect(spoken("Voisynk - a reading tool")).toBe("Voisynk - a reading tool");
     expect(spoken("•bold and *emphasis*")).toBe("•bold and *emphasis*");
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  2 failed | 342 passed (344)`, `tsc ok`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task2-code.patch` and apply it with `git apply /tmp/4d-task2-code.patch`, or make the changes by hand:

````diff
diff --git a/core/src/text/speakable/scan.ts b/core/src/text/speakable/scan.ts
index e58788c..2048e79 100644
--- a/core/src/text/speakable/scan.ts
+++ b/core/src/text/speakable/scan.ts
@@ -5,8 +5,13 @@ import type { Piece } from "./types";
 const WORD_CHAR = /[A-Za-z0-9_]/;
 /** A list marker at the start of a line (before a space): not spoken; the line start already ends a sentence. */
 const LINE_MARKER = /[•◦▪‣●○■□▸►–*-]/;
-/** A bullet in the middle of a line, between spaces (list items joined onto one line): spoken as a full stop. */
-const INLINE_BULLET = /[•◦‣●○▸►]/;
+/**
+ * A bullet, square or middle dot in the middle of a line, between spaces (list items joined onto one line, or
+ * "Home · About"): spoken as a full stop.
+ */
+const INLINE_BULLET = /[•◦‣●○▸►▪■□·]/;
+/** Where an image or icon sat in text copied from Chrome (U+FFFC): never spoken. */
+const OBJECT_MARK = "\uFFFC";
 /** Spaces, tabs and non-breaking spaces (copied web text often has them around separators). */
 const BLANK = /[ \t\u00a0]/;
 /** What may follow a bullet: a blank, a line break, or the end of the text. */
@@ -52,6 +57,11 @@ export function scanProse(
   let verbatimStart = from;
   let i = from;
   while (i < to) {
+    if (text[i] === OBJECT_MARK) {
+      builder.addVerbatim(verbatimStart, i);
+      verbatimStart = ++i;
+      continue;
+    }
     // Bullets: Kokoro loses word timings after a spoken "•", and they aren't words anyway.
     if (
       bullets &&
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  344 passed (344)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add core/src/text/speakable/build.test.ts core/src/text/speakable/scan.ts
git commit -m "feat(core): don't speak Chrome's object mark, or a square or middle dot between words"
```

---
### Task 3: The speech document's `remake`

**Files:**
- Test: `core/src/reader/fakeDocument.ts`
- Test: `core/src/speech/document.test.ts`
- Modify: `core/src/speech/document.ts`
- Modify: `core/src/speech/types.ts`

`SpeechDocument.remake(offset)` drops the made piece covering `offset` and every piece after it, and starts a new short run (FIRST_PIECE) at that piece's start; a "done" document starts making again. It returns false for an offset no made piece covers, and once the document has failed or been cancelled. The Reader's fake document (`core/src/reader/fakeDocument.ts`) gets a matching `remake` that records its offsets in `remakes`; it goes in with the tests.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task3-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task3-tests.patch`, or make the changes by hand:

````diff
diff --git a/core/src/reader/fakeDocument.ts b/core/src/reader/fakeDocument.ts
index b50da4c..8f1a4c5 100644
--- a/core/src/reader/fakeDocument.ts
+++ b/core/src/reader/fakeDocument.ts
@@ -5,6 +5,8 @@ import type { SpeechDocument, SpeechDocumentStatus, SpeechPiece } from "../speec
 export interface FakeDocument extends SpeechDocument {
   /** Every need() offset, in order. */
   readonly needs: number[];
+  /** Every remake() offset that remade, in order. */
+  readonly remakes: number[];
   /** Every planned piece, made or not, in order. */
   readonly plan: readonly SpeechPiece[];
   /** Make planned piece `index` (0-based). */
@@ -40,6 +42,7 @@ export function createFakeDocument(pieceTexts: string[], name = "p"): FakeDocume
   plan[plan.length - 1].end = textEnd;
   const listeners = new Set<() => void>();
   const needs: number[] = [];
+  const remakes: number[] = [];
   let made: SpeechPiece[] = [];
   let status: SpeechDocumentStatus = "making";
   let error: string | null = null;
@@ -53,6 +56,7 @@ export function createFakeDocument(pieceTexts: string[], name = "p"): FakeDocume
     textStart: 0,
     textEnd,
     needs,
+    remakes,
     plan,
     status: () => status,
     error: () => error,
@@ -61,6 +65,15 @@ export function createFakeDocument(pieceTexts: string[], name = "p"): FakeDocume
     need: (offset) => {
       needs.push(offset);
     },
+    remake(offset) {
+      const piece = made.find((p) => p.start <= offset && offset < p.end);
+      if (!piece || (status !== "making" && status !== "done")) return false;
+      remakes.push(offset);
+      made = made.filter((p) => p.start < piece.start);
+      status = "making";
+      changed();
+      return true;
+    },
     onChange(listener) {
       listeners.add(listener);
       return () => {
diff --git a/core/src/speech/document.test.ts b/core/src/speech/document.test.ts
index 93c92a3..ca09ff0 100644
--- a/core/src/speech/document.test.ts
+++ b/core/src/speech/document.test.ts
@@ -240,6 +240,48 @@ describe("createSpeechDocument", () => {
     expect(document.status()).toBe("done");
   });
 
+  it("remakes the text from a made piece on: drops it and the pieces after it, keeps the ones before", async () => {
+    const fake = fakeEngine();
+    const text = sentences(10, 50); // 500 characters
+    const document = createSpeechDocument(fake.engine, text, { voice: "af_heart" });
+    await fake.answerAll();
+    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
+      [0, 100],
+      [100, 300],
+      [300, 499],
+    ]);
+    const changes = count(document);
+    expect(document.remake(150)).toBe(true);
+    expect(changes()).toBe(1);
+    expect(document.status()).toBe("making");
+    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([[0, 100]]);
+    await fake.started();
+    expect([text.indexOf(fake.pending[0].text), fake.pending[0].text.length + 1]).toEqual([100, 100]); // a short run
+    await fake.answerAll();
+    expect(document.pieces().map((p) => [p.start, p.end])).toEqual([
+      [0, 100],
+      [100, 200],
+      [200, 400],
+      [400, 499],
+    ]);
+    expect(document.status()).toBe("done");
+  });
+
+  it("doesn't remake where no piece is made, or once it has failed or been cancelled", async () => {
+    const fake = fakeEngine();
+    const document = createSpeechDocument(fake.engine, sentences(10, 50), { voice: "af_heart" });
+    await fake.answer(); // [0, 100); [100, 300) in flight
+    expect(document.remake(150)).toBe(false);
+    document.cancel();
+    expect(document.remake(50)).toBe(false);
+    expect(document.pieces()).toHaveLength(1);
+    const failing = createSpeechDocument(fake.engine, "One. Two.", { voice: "af_heart" });
+    await fake.answer(); // the cancelled document's piece in flight
+    await fake.answer(new Error("Engine down"));
+    expect(failing.status()).toBe("failed");
+    expect(failing.remake(0)).toBe(false);
+  });
+
   it("lets a listener call need(), cancel() or unsubscribe while it's being notified", async () => {
     const fake = fakeEngine();
     const text = sentences(10, 50);
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  2 failed | 344 passed (346)` (`document.remake is not a function`), and `tsc errors` (the fake document has `remake`, the type not yet).

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task3-code.patch` and apply it with `git apply /tmp/4d-task3-code.patch`, or make the changes by hand:

````diff
diff --git a/core/src/speech/document.ts b/core/src/speech/document.ts
index 84df0c4..cb52a14 100644
--- a/core/src/speech/document.ts
+++ b/core/src/speech/document.ts
@@ -32,7 +32,8 @@ function message(err: unknown): string {
  *
  * A run starts with a short piece, and each next one may be twice as long (see nextSize). A run skips over
  * pieces already made and goes on after them; at the end of the text, making goes back to the earliest
- * unmade text. `need()` starts a new run at the sentence holding an offset.
+ * unmade text. `need()` starts a new run at the sentence holding an offset; `remake()` drops the pieces from
+ * one on and starts a new run there.
  */
 export function createSpeechDocument(engine: SpeechEngine, source: string, options: SpeechDocumentOptions): SpeechDocument {
   const speakable = toSpeakable(source, { format: options.format });
@@ -136,6 +137,17 @@ export function createSpeechDocument(engine: SpeechEngine, source: string, optio
     pump();
   }
 
+  function remake(offset: number): boolean {
+    const piece = pieceAt(offset);
+    if (!piece || (status !== "making" && status !== "done")) return false;
+    pieces = pieces.slice(0, piecesUpTo(piece.start) - 1);
+    status = "making";
+    run = { from: piece.start, size: FIRST_PIECE, fill: false };
+    changed();
+    pump();
+    return true;
+  }
+
   // Start right after this task, so a need() made straight away (e.g. by reader.replace) decides where.
   void Promise.resolve().then(pump);
   return {
@@ -148,6 +160,7 @@ export function createSpeechDocument(engine: SpeechEngine, source: string, optio
     pieces: () => pieces,
     pieceAt,
     need,
+    remake,
     onChange(listener) {
       listeners.add(listener);
       return () => {
diff --git a/core/src/speech/types.ts b/core/src/speech/types.ts
index 756c515..a987fed 100644
--- a/core/src/speech/types.ts
+++ b/core/src/speech/types.ts
@@ -60,6 +60,13 @@ export interface SpeechDocument {
   pieceAt(offset: number): SpeechPiece | null;
   /** Make the text at `offset` next. Does nothing if it's made, once the document has stopped making, or for an offset outside the text. */
   need(offset: number): void;
+  /**
+   * Make the text from the made piece covering `offset` on again, as when its audio has gone (e.g. the engine's
+   * cache was cleared): that piece and every one after it are dropped, and a new short run starts at its start.
+   * Returns whether it did: not for an offset no made piece covers, nor once the document has failed or been
+   * cancelled. A "done" document starts making again.
+   */
+  remake(offset: number): boolean;
   /**
    * Called after each change: a piece made, or the status changed. Returns an unsubscribe function.
    * A listener that throws doesn't stop the document; the error is reported as an unhandled rejection.
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  346 passed (346)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add core/src/reader/fakeDocument.ts core/src/speech/document.test.ts core/src/speech/document.ts core/src/speech/types.ts
git commit -m "feat(core): a speech document can make its text again from a piece whose audio has gone"
```

---
### Task 4: The Reader makes a piece whose audio has gone again

**Files:**
- Test: `core/src/reader/reader.test.ts`
- Modify: `core/src/reader/reader.ts`

When a piece's audio fails to load (`land`), or the audio errors while a piece plays, the Reader asks the document to `remake` that piece (once per piece start, per document: `remade`) and heads for the same place again: the target it was landing on, or the current word. It then waits as for any unmade text (buffering while playing; loading for the first piece) and plays on when the piece is made. A piece that fails again, or a document that can't remake (failed, cancelled), ends as before: empty with the error (a load), or paused with it (playback). Two existing tests that used an audio error only to get an error shown now fail the document first, so the error stays.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task4-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task4-tests.patch`, or make the changes by hand:

````diff
diff --git a/core/src/reader/reader.test.ts b/core/src/reader/reader.test.ts
index 8f60595..79e5c79 100644
--- a/core/src/reader/reader.test.ts
+++ b/core/src/reader/reader.test.ts
@@ -138,13 +138,31 @@ describe("load", () => {
     expect(calls()).toEqual(["load p0.wav", "rate 1", "preload p1.wav"]);
   });
 
-  it("ends up empty with an error when the first piece's audio fails to load", async () => {
+  it("makes the first piece again when its audio fails to load, and lands on it", async () => {
     const { reader, document, audio } = setup();
     document.make(0);
     const done = reader.load(document);
+    audio.rejectLoad("p0.wav", "Not found");
+    await flush();
+    expect(document.remakes).toEqual([0]);
+    expect(reader.getState()).toMatchObject({ status: "loading", error: null });
+    document.make(0);
+    audio.resolveLoad("p0.wav");
+    await done;
+    expect(reader.getState()).toMatchObject({ status: "stopped", document });
+  });
+
+  it("ends up empty with an error when the first piece's audio fails again after being made again", async () => {
+    const { reader, document, audio } = setup();
+    document.make(0);
+    const done = reader.load(document);
+    audio.rejectLoad("p0.wav", "Not found");
+    await flush();
+    document.make(0);
     audio.rejectLoad("p0.wav", "Bad audio");
     await done;
     expect(reader.getState()).toMatchObject({ status: "empty", document: null, error: "Bad audio" });
+    expect(document.remakes).toEqual([0]);
     expect(document.status()).toBe("cancelled");
   });
 
@@ -227,10 +245,28 @@ describe("playing", () => {
     expect(reader.getState()).toMatchObject({ error: "Autoplay blocked" });
   });
 
-  it("records a playback error and pauses", async () => {
-    const { reader, audio } = await playing();
+  it("makes the playing piece again on a playback error, and carries on from the same word", async () => {
+    const { reader, document, audio, calls } = await playing();
+    audio.advance(1.1);
+    expect(word(reader)).toBe("Two");
+    audio.emit({ type: "error", message: "Not found" });
+    expect(document.remakes).toEqual([0]);
+    expect(reader.getState()).toMatchObject({ status: "buffering", currentWord: null, error: null });
+    calls();
+    document.make(0);
+    expect(calls()).toContain("load p0.wav");
+    audio.resolveLoad("p0.wav");
+    await flush();
+    expect(calls()).toEqual(["rate 1", "seek 1", "play"]);
+    expect(reader.getState()).toMatchObject({ status: "playing", currentWord: { text: "Two" } });
+  });
+
+  it("records a playback error and pauses when the piece can't be made again", async () => {
+    const { reader, document, audio } = await playing();
+    document.fail("Speech engine not reachable"); // a failed document makes nothing again
     audio.emit({ type: "error", message: "Decode failed" });
     expect(reader.getState()).toMatchObject({ status: "paused", error: "Decode failed" });
+    expect(document.remakes).toEqual([]);
   });
 
   it("plays on into the next piece when it's made, at the same speed", async () => {
@@ -248,6 +284,25 @@ describe("playing", () => {
     expect(word(reader)).toBe("Four.");
   });
 
+  it("makes the next piece again when its audio fails to load, buffering meanwhile, then plays on", async () => {
+    const { reader, document, audio, calls } = await playing();
+    document.make(1);
+    audio.end();
+    audio.rejectLoad("p1.wav", "Not found");
+    await flush();
+    expect(document.remakes).toEqual([16]);
+    expect(document.needs).toContain(16);
+    expect(reader.getState()).toMatchObject({ status: "buffering", error: null });
+    calls();
+    document.make(1);
+    expect(calls()).toContain("load p1.wav");
+    audio.resolveLoad("p1.wav");
+    await flush();
+    expect(status(reader)).toBe("playing");
+    audio.advance(0.1);
+    expect(word(reader)).toBe("Four.");
+  });
+
   it("buffers at a piece's end when the next isn't made, then plays on when it is", async () => {
     const { reader, document, audio, calls } = await playing();
     audio.advance(2.5);
@@ -514,6 +569,7 @@ describe("stop and end", () => {
     await done;
     t.reader.play();
     t.audio.advance(1.5);
+    document.fail("Speech engine not reachable"); // so the error stays: a failed document makes nothing again
     t.audio.emit({ type: "error", message: "glitch" });
     t.audio.end();
     t.states.length = 0;
@@ -670,6 +726,7 @@ describe("listeners acting while a piece lands", () => {
       }
     });
     void reader.load(document);
+    document.fail("Speech engine not reachable"); // so the failed load empties the Reader: nothing is made again
     audio.rejectLoad("p0.wav", "Bad audio");
     await flush();
     expect(reader.getState()).toMatchObject({ status: "loading", document: fallback });
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  4 failed | 345 passed (349)`, `tsc ok`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task4-code.patch` and apply it with `git apply /tmp/4d-task4-code.patch`, or make the changes by hand:

````diff
diff --git a/core/src/reader/reader.ts b/core/src/reader/reader.ts
index 2b3a34f..72ddaf3 100644
--- a/core/src/reader/reader.ts
+++ b/core/src/reader/reader.ts
@@ -83,6 +83,8 @@ export function createReader(audio: AudioPort): Reader {
   let held: SpeechPiece | null = null;
   /** The piece last handed to `audio.preload`. */
   let preloaded: SpeechPiece | null = null;
+  /** Starts of the pieces made again because their audio had gone: each is made again once per document. */
+  const remade = new Set<number>();
   /** The piece and sentence index behind state.currentSentence, so ticks reuse the same object. */
   let shown: { piece: SpeechPiece; sentence: number } | null = null;
   /** Bumped by every move (moveTo), audio load, unload and dispose; an audio load whose id is no longer current is stale. */
@@ -134,6 +136,17 @@ export function createReader(audio: AudioPort): Reader {
     held = null;
     preloaded = null;
     shown = null;
+    remade.clear();
+  }
+
+  /**
+   * `gone`'s audio failed (e.g. the engine's cache was cleared): have the document make its text again, once per
+   * piece. Returns whether it will; the Reader then waits for it as for any unmade text.
+   */
+  function remake(gone: SpeechPiece): boolean {
+    if (!document || remade.has(gone.start) || !document.remake(gone.start)) return false;
+    remade.add(gone.start);
+    return true;
   }
 
   function failToEmpty(error: string): void {
@@ -169,7 +182,15 @@ export function createReader(audio: AudioPort): Reader {
     try {
       await audio.load(next.audio);
     } catch (err) {
-      if (id === loadId) failToEmpty(message(err));
+      if (id !== loadId) return;
+      const to = target;
+      landing = false;
+      if (to && remake(next)) {
+        target = null; // head for it again: it's no longer made
+        moveTo(to);
+      } else {
+        failToEmpty(message(err));
+      }
       return;
     }
     if (id !== loadId || !target) return;
@@ -268,11 +289,18 @@ export function createReader(audio: AudioPort): Reader {
         if (index >= 0) showWord(piece, index);
         break;
       }
-      case "error":
+      case "error": {
         // Nothing loaded, or moving on: the error belongs to audio that is gone or being replaced.
         if (state.status === "empty" || target) break;
+        // The piece's audio has gone: carry on from the same word once it's made again.
+        const offset = state.currentWord?.spoken?.start ?? piece?.start;
+        if (piece && offset !== undefined && remake(piece)) {
+          moveTo({ offset, play: state.status === "playing", stopped: false, sentence: false, kind: "move" });
+          break;
+        }
         set({ error: event.message, status: state.status === "playing" ? "paused" : state.status });
         break;
+      }
     }
   }
   const unsubscribe = audio.onEvent(onEvent);
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
```

Expected: `Tests  349 passed (349)`, `tsc ok`.

- [ ] **Step 5: Commit**

```bash
git add core/src/reader/reader.test.ts core/src/reader/reader.ts
git commit -m "feat(core): the reader makes a piece whose audio has gone again, and plays on from the same word"
```

---
### Task 5: Audio addresses carry when their audio was made

**Files:**
- Modify: `adapters/speech/kokoro/server.py`
- Test: `adapters/speech/kokoro/test_server.py`

The engine serves audio as immutable for a year, so audio made again after the cache was cleared needs an address of its own: `/api/audio/<key>.wav?made=<ms>`, stored in the cached answer (a cached answer keeps its address). Any query is ignored when serving. The tests get two helpers, `key_of` and `without_made`, for the places that took the key from the address or compared a rebuilt answer with the first.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task5-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task5-tests.patch`, or make the changes by hand:

````diff
diff --git a/adapters/speech/kokoro/test_server.py b/adapters/speech/kokoro/test_server.py
index c8a78a7..2237f56 100644
--- a/adapters/speech/kokoro/test_server.py
+++ b/adapters/speech/kokoro/test_server.py
@@ -26,6 +26,16 @@ VOICES = ["af_heart", "bf_emma"]
 WAV = b"RIFF fake wav"  # 13 bytes
 
 
+def key_of(audio: str) -> str:
+    """The cache key behind an audio URL ("/api/audio/<key>.wav?made=…")."""
+    return audio.split("/")[-1].split("?")[0].removesuffix(".wav")
+
+
+def without_made(body: dict) -> dict:
+    """A /api/speech answer without its audio URL's ?made=, which changes each time the audio is made."""
+    return {**body, "audio": body["audio"].split("?")[0]}
+
+
 class FakeSynth:
     """Writes a placeholder WAV and one timed word per space-separated token; records each call.
 
@@ -105,7 +115,7 @@ class ServerTest(unittest.TestCase):
         self.assertEqual(body["text"], "Hello there.")
         self.assertEqual(body["voice"], "bf_emma")
         self.assertEqual(body["sampleRate"], kokoro_engine.SAMPLE_RATE)
-        self.assertRegex(body["audio"], r"^/api/audio/[0-9a-f]{64}\.wav$")
+        self.assertRegex(body["audio"], r"^/api/audio/[0-9a-f]{64}\.wav\?made=\d+$")
         self.assertEqual(body["words"], [{"text": "Hello", "start": 0, "end": 0.5}, {"text": "there.", "start": 1, "end": 1.5}])
         self.assertEqual(self.synth.calls, [("Hello there.", "bf_emma")])
 
@@ -189,24 +199,24 @@ class ServerTest(unittest.TestCase):
     def test_rebuilds_a_corrupt_cache_entry(self) -> None:
         self.start()
         _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
-        key = first["audio"].split("/")[-1].removesuffix(".wav")
+        key = key_of(first["audio"])
         (self.cache_dir / f"{key}.json").write_text("{not json")
         status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
-        self.assertEqual((status, again), (200, first))
+        self.assertEqual((status, without_made(again)), (200, without_made(first)))
         self.assertEqual(len(self.synth.calls), 2)
 
     def test_rebuilds_a_cache_entry_without_words(self) -> None:
         self.start()
         _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
-        key = first["audio"].split("/")[-1].removesuffix(".wav")
+        key = key_of(first["audio"])
         (self.cache_dir / f"{key}.json").write_text('{"text": "Hi."}')
         status, again = self.speak({"text": "Hi.", "voice": "af_heart"})
-        self.assertEqual((status, again), (200, first))
+        self.assertEqual((status, without_made(again)), (200, without_made(first)))
         self.assertEqual(len(self.synth.calls), 2)
 
     def age(self, audio: str, seconds: float = 2 * speech_cache.PROTECT) -> Path:
         """Make the entry behind an audio URL look last used `seconds` ago (both its files); its .json."""
-        path = self.cache_dir / audio.split("/")[-1].replace(".wav", ".json")
+        path = self.cache_dir / f"{key_of(audio)}.json"
         moment = time.time() - seconds
         os.utime(path, (moment, moment))
         os.utime(path.with_suffix(".wav"), (moment, moment))
@@ -247,7 +257,7 @@ class ServerTest(unittest.TestCase):
         _, old = self.speak({"text": "Hi.", "voice": "af_heart"})
         self.age(old["audio"])
         _, new = self.speak({"text": "Hello.", "voice": "af_heart"})
-        sizes = {audio: sum(p.stat().st_size for p in self.cache_dir.glob(audio.split("/")[-1].replace(".wav", ".*")))
+        sizes = {audio: sum(p.stat().st_size for p in self.cache_dir.glob(f"{key_of(audio)}.*"))
                  for audio in (old["audio"], new["audio"])}
         status, _, data = self.request("POST", "/api/cache/clear", b"{}")
         self.assertEqual((status, json.loads(data)), (200, {"cleared": sizes[old["audio"]], "kept": sizes[new["audio"]]}))
@@ -332,6 +342,18 @@ class ServerTest(unittest.TestCase):
         self.assertEqual(results[0], results[1])
         self.assertEqual(len(self.synth.calls), 1)
 
+    def test_audio_made_again_gets_a_new_address_and_any_address_of_it_is_served(self) -> None:
+        self.start()
+        _, first = self.speak({"text": "Hi.", "voice": "af_heart"})
+        for path in self.cache_dir.glob(f"{key_of(first['audio'])}.*"):
+            path.unlink()  # as when the cache is cleared
+        time.sleep(0.002)
+        _, again = self.speak({"text": "Hi.", "voice": "af_heart"})
+        self.assertEqual(key_of(again["audio"]), key_of(first["audio"]))
+        self.assertNotEqual(again["audio"], first["audio"])  # a web view mustn't take one for the other
+        for path in (again["audio"], first["audio"], again["audio"].split("?")[0]):
+            self.assertEqual(self.request("GET", path)[0], 200, path)
+
     def test_serves_cached_audio_and_404s_anything_else(self) -> None:
         self.start()
         _, body = self.speak({"text": "Hi.", "voice": "af_heart"})
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -3)
```

Expected: `Ran 102 tests`, `FAILED (failures=2)`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task5-code.patch` and apply it with `git apply /tmp/4d-task5-code.patch`, or make the changes by hand:

````diff
diff --git a/adapters/speech/kokoro/server.py b/adapters/speech/kokoro/server.py
index 1d4bbe2..c7b6b5d 100644
--- a/adapters/speech/kokoro/server.py
+++ b/adapters/speech/kokoro/server.py
@@ -176,7 +176,9 @@ class SpeechService:
                 "text": text,
                 "voice": voice,
                 "sampleRate": kokoro_engine.SAMPLE_RATE,
-                "audio": f"/api/audio/{key}.wav",
+                # When it was made: audio is served as immutable, so audio made again (after the cache was cleared)
+                # needs an address of its own, or a web view could play the copy it kept, or keep a failure.
+                "audio": f"/api/audio/{key}.wav?made={time.time_ns() // 1_000_000}",
                 "words": words,
             }
             # The JSON goes last: an entry counts as cached only once both files exist.
@@ -226,8 +228,8 @@ class SpeechService:
         return data if isinstance(data, dict) and isinstance(data.get("words"), list) else None
 
     def audio_file(self, path: str) -> Path | None:
-        """The cached WAV for an /api/audio/<key>.wav path, or None (bad key or not cached)."""
-        match = AUDIO_PATH.fullmatch(path)
+        """The cached WAV for an /api/audio/<key>.wav path (any query ignored), or None (bad key or not cached)."""
+        match = AUDIO_PATH.fullmatch(path.split("?", 1)[0])
         if not match:
             return None
         wav = self.cache_dir / f"{match.group(1)}.wav"
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -3)
```

Expected: `Ran 102 tests`, `OK`.

- [ ] **Step 5: Commit**

```bash
git add adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py
git commit -m "feat(engine): an audio address carries when its audio was made, so audio made again has its own"
```

---
### Task 6: Warm-up one language at a time, the user's voice first

**Files:**
- Modify: `adapters/speech/kokoro/kokoro_engine.py`
- Modify: `adapters/speech/kokoro/server.py`
- Test: `adapters/speech/kokoro/test_server.py`

`kokoro_engine.warm_up(voices)` becomes `warm_up_steps(voices, first)`: one step per language, `first`'s first; the first step logs `warm-up done in …s` (the desktop app's ready line, unchanged), later ones `warmed language 'b' in …s`. `EngineServer.warm_up(steps)` runs each under the synthesis lock on its own, with a 50 ms gap (`STEP_GAP`) so a waiting request goes first; a failed first step logs `warm-up failed` (as before) and skips the rest, a failed later step logs `a later warm-up step failed`. `--voice NAME` (`chosen_voice`: the first voice in voices.txt when not given or unknown, with a warning) picks the first language and keep-warm's voice.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task6-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task6-tests.patch`, or make the changes by hand:

````diff
diff --git a/adapters/speech/kokoro/test_server.py b/adapters/speech/kokoro/test_server.py
index 2237f56..d4f8a8f 100644
--- a/adapters/speech/kokoro/test_server.py
+++ b/adapters/speech/kokoro/test_server.py
@@ -448,7 +448,7 @@ class ServerTest(unittest.TestCase):
         gate = threading.Event()
         self.start()
         entered = threading.Event()
-        warming = threading.Thread(target=self.server.warm_up, args=(lambda: (entered.set(), gate.wait(5)),))
+        warming = threading.Thread(target=self.server.warm_up, args=([lambda: (entered.set(), gate.wait(5))],))
         warming.start()
         self.assertTrue(entered.wait(5))
         speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
@@ -466,25 +466,52 @@ class ServerTest(unittest.TestCase):
         def broken() -> None:
             raise RuntimeError("no GPU after all")
 
+        later = mock.Mock()
         with self.assertLogs("voisynk.server", level="WARNING") as logs:
-            self.server.warm_up(broken)
+            self.server.warm_up([broken, later])
         self.assertIn("warm-up failed: no GPU after all", logs.output[0])
+        later.assert_not_called()  # the first request loads what it needs
         self.assertEqual(self.speak({"text": "Hi.", "voice": "af_heart"})[0], 200)
 
+    def test_a_later_warm_up_step_that_fails_is_logged_as_such(self) -> None:
+        self.start()
+        with self.assertLogs("voisynk.server", level="WARNING") as logs:
+            self.server.warm_up([mock.Mock(), mock.Mock(side_effect=RuntimeError("no UK voice"))])
+        self.assertEqual(len(logs.output), 1)
+        self.assertIn("a later warm-up step failed: no UK voice", logs.output[0])
+        self.assertNotIn("warm-up failed", logs.output[0])  # the desktop app already counted the engine ready
+
+    def test_a_request_goes_between_warm_up_steps(self) -> None:
+        gate = threading.Event()
+        self.start()
+        entered = threading.Event()
+        calls_when_second_step_ran: list[int] = []
+        steps = [lambda: (entered.set(), gate.wait(5)), lambda: calls_when_second_step_ran.append(len(self.synth.calls))]
+        warming = threading.Thread(target=self.server.warm_up, args=(steps,))
+        warming.start()
+        self.assertTrue(entered.wait(5))
+        speaking = threading.Thread(target=lambda: self.speak({"text": "Hi.", "voice": "af_heart"}))
+        speaking.start()
+        time.sleep(0.2)  # the request now waits for the first step
+        gate.set()
+        speaking.join(timeout=5)
+        warming.join(timeout=5)
+        self.assertEqual(calls_when_second_step_ran, [1])  # the request went before the second step
+
     def test_the_log_lines_the_desktop_app_parses_keep_their_wording(self) -> None:
         # engine.rs is_ready looks for "warm-up done" and "warm-up failed"
         with mock.patch.object(kokoro_engine, "synthesize"), self.assertLogs("voisynk.engine", level="INFO") as logs:
-            kokoro_engine.warm_up(["af_heart"])
+            kokoro_engine.warm_up_steps(["af_heart"], "af_heart")[0]()
         self.assertRegex(logs.output[-1], r"warm-up done in \d+\.\ds")
         self.start()
         with self.assertLogs("voisynk.server", level="WARNING") as logs:
-            self.server.warm_up(mock.Mock(side_effect=RuntimeError("x")))
+            self.server.warm_up([mock.Mock(side_effect=RuntimeError("x"))])
         self.assertRegex(logs.output[0], r"warm-up failed: x")
 
     def test_idle_exit_waits_for_the_warm_up(self) -> None:
         gate = threading.Event()
         self.start(idle=0.3)
-        warming = threading.Thread(target=self.server.warm_up, args=(lambda: gate.wait(5),))
+        warming = threading.Thread(target=self.server.warm_up, args=([lambda: gate.wait(5)],))
         warming.start()
         time.sleep(0.8)
         self.assertTrue(self.thread.is_alive())
@@ -496,10 +523,23 @@ class ServerTest(unittest.TestCase):
 
 
 class WarmUpTest(unittest.TestCase):
-    def test_speaks_once_with_the_first_voice_of_each_language(self) -> None:
-        with mock.patch.object(kokoro_engine, "synthesize") as synthesize:
-            kokoro_engine.warm_up(["af_heart", "am_adam", "bf_emma", "bm_george"])
-        self.assertEqual([call.args[1] for call in synthesize.call_args_list], ["af_heart", "bf_emma"])
+    def test_steps_through_one_voice_per_language_the_users_first(self) -> None:
+        steps = kokoro_engine.warm_up_steps(["af_heart", "am_adam", "bf_emma", "bm_george"], "bf_emma")
+        self.assertEqual(len(steps), 2)
+        with mock.patch.object(kokoro_engine, "synthesize") as synthesize, self.assertLogs("voisynk.engine") as logs:
+            for step in steps:
+                step()
+        self.assertEqual([call.args[1] for call in synthesize.call_args_list], ["bf_emma", "af_heart"])
+        self.assertRegex(logs.output[0], r"warm-up done in \d+\.\ds")  # ready for the user's voice
+        self.assertRegex(logs.output[1], r"warmed language 'a' in \d+\.\ds")
+
+    def test_the_voice_is_the_one_asked_for_or_else_the_first(self) -> None:
+        voices = ["af_heart", "bf_emma"]
+        self.assertEqual(server.chosen_voice("bf_emma", voices), "bf_emma")
+        self.assertEqual(server.chosen_voice(None, voices), "af_heart")
+        with self.assertLogs("voisynk.server", level="WARNING") as logs:
+            self.assertEqual(server.chosen_voice("xx_nobody", voices), "af_heart")
+        self.assertIn("unknown voice 'xx_nobody'", logs.output[0])
 
     def test_keeping_warm_speaks_one_short_word_and_says_so(self) -> None:
         with mock.patch.object(kokoro_engine, "synthesize") as synthesize, self.assertLogs("voisynk.engine") as logs:
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -3)
```

Expected: `Ran 105 tests`, `FAILED (failures=5, errors=4)`.

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task6-code.patch` and apply it with `git apply /tmp/4d-task6-code.patch`, or make the changes by hand:

````diff
diff --git a/adapters/speech/kokoro/kokoro_engine.py b/adapters/speech/kokoro/kokoro_engine.py
index 634be2c..ce4c99d 100644
--- a/adapters/speech/kokoro/kokoro_engine.py
+++ b/adapters/speech/kokoro/kokoro_engine.py
@@ -10,6 +10,7 @@ import os
 import shutil
 import tempfile
 import time
+from collections.abc import Callable
 from importlib.metadata import version
 from pathlib import Path
 
@@ -213,21 +214,32 @@ def synthesize(text: str, voice: str, wav_path: Path) -> list[dict]:
     return words
 
 
-def warm_up(voices: list[str]) -> None:
-    """Load the model and speak one short sentence per language, so first requests needn't wait for either.
+def warm_up_steps(voices: list[str], first: str) -> list[Callable[[], None]]:
+    """The warm-up, one step per language, `first`'s language first: each speaks a short sentence in one voice of
+    its language, so first requests needn't wait for the model or the language's pronunciation setup.
 
-    On the Apple GPU the very first run is several times slower (it compiles its kernels), and each
-    language's pronunciation setup loads on its first use; this pays both early.
+    On the Apple GPU the very first run is several times slower (it compiles its kernels), and each language's
+    pronunciation setup loads on its first use; this pays both early. The first step also loads the model, and
+    logs "warm-up done": the engine is then ready for the user's voice, while the other languages follow.
     """
-    started = time.perf_counter()
-    first_per_language: dict[str, str] = {}
+    first_per_language = {first[0]: first}
     for voice in voices:
         first_per_language.setdefault(voice[0], voice)
-    with tempfile.TemporaryDirectory() as tmp:
-        for voice in first_per_language.values():
-            synthesize("Getting ready to read.", voice, Path(tmp) / f"{voice}.wav")
-    # the desktop app parses this line (engine.rs engine_url / is_ready)
-    log.info("warm-up done in %.1fs", time.perf_counter() - started)
+
+    def step(voice: str, ready: bool) -> Callable[[], None]:
+        def run() -> None:
+            started = time.perf_counter()
+            with tempfile.TemporaryDirectory() as tmp:
+                synthesize("Getting ready to read.", voice, Path(tmp) / f"{voice}.wav")
+            if ready:
+                # the desktop app parses this line (engine.rs engine_url / is_ready)
+                log.info("warm-up done in %.1fs", time.perf_counter() - started)
+            else:
+                log.info("warmed language %r in %.1fs", voice[0], time.perf_counter() - started)
+
+        return run
+
+    return [step(voice, i == 0) for i, voice in enumerate(first_per_language.values())]
 
 
 def keep_warm(voice: str) -> None:
diff --git a/adapters/speech/kokoro/server.py b/adapters/speech/kokoro/server.py
index c7b6b5d..e211338 100644
--- a/adapters/speech/kokoro/server.py
+++ b/adapters/speech/kokoro/server.py
@@ -4,7 +4,7 @@ Usage (from adapters/speech/kokoro):
     uv run server.py [--port 8787] [--idle-exit MINUTES] [--cache-dir PATH]
                      [--device auto|cpu|mps|cuda] [--no-warm-up] [--log-level debug|info|warning]
                      [--allow-origin ORIGIN ...] [--exit-with PID]
-                     [--keep-warm MINUTES] [--models-dir PATH]
+                     [--keep-warm MINUTES] [--models-dir PATH] [--voice NAME]
 
 Endpoints (127.0.0.1 only; requests must be addressed to 127.0.0.1 or localhost, and a browser page may call
 them only from an origin given with --allow-origin):
@@ -41,6 +41,8 @@ MAX_BODY = 2_000_000
 # Seconds a connection may stall while sending its request; synthesis time doesn't count.
 READ_TIMEOUT = 30.0
 AUDIO_PATH = re.compile(r"/api/audio/([0-9a-f]{64})\.wav")
+# Between warm-up steps: a request waiting for the synthesis lock takes it before the next step does.
+STEP_GAP = 0.05
 RANGE = re.compile(r"bytes=(\d*)-(\d*)")
 
 Synthesize = Callable[[str, str, Path], list[dict]]
@@ -192,14 +194,20 @@ class SpeechService:
         with self.lock:
             return self.cache.clear()
 
-    def warm_up(self, warm: Callable[[], None]) -> None:
-        """Run `warm` (e.g. load the model) under the synthesis lock, so requests wait for it instead of racing it."""
+    def warm_up(self, warm: Callable[[], None], first: bool = True) -> bool:
+        """Run `warm` (e.g. load the model) under the synthesis lock, so requests wait for it instead of racing it.
+        `first`: the warm-up's first step, after which the engine counts as ready. Returns whether it worked."""
         with self.lock:
             try:
                 warm()
             except Exception as err:  # a failed warm-up only costs speed: the first request loads the model instead
-                # the desktop app parses this line (engine.rs engine_url / is_ready)
-                log.warning("warm-up failed: %s", err, exc_info=True)
+                if first:
+                    # the desktop app parses this line (engine.rs engine_url / is_ready)
+                    log.warning("warm-up failed: %s", err, exc_info=True)
+                else:
+                    log.warning("a later warm-up step failed: %s", err, exc_info=True)
+                return False
+        return True
 
     def _temp(self, prefix: str, suffix: str) -> Path:
         """A new, uniquely named file in the cache directory (unique even across engine processes)."""
@@ -434,10 +442,16 @@ class EngineServer(ThreadingHTTPServer):
     def busy(self) -> "_Busy":
         return _Busy(self)
 
-    def warm_up(self, warm: Callable[[], None]) -> None:
-        """The service's warm-up, counted as activity: idle exit waits for it, and its clock starts after it."""
+    def warm_up(self, steps: list[Callable[[], None]]) -> None:
+        """The service's warm-up, step by step, counted as activity: idle exit waits for it, and its clock starts
+        after it. Each step holds the synthesis lock on its own, and a request waiting for it goes before the next
+        step; a step that fails ends the warm-up (the first request then loads what it needs)."""
         with self.busy():
-            self.service.warm_up(warm)
+            for i, step in enumerate(steps):
+                if i > 0:
+                    time.sleep(STEP_GAP)
+                if not self.service.warm_up(step, first=i == 0):
+                    break
 
     def keep_warm(self, every: float, warm: Callable[[], None]) -> None:
         """Run `warm` after each `every` seconds without requests, under the synthesis lock.
@@ -531,6 +545,16 @@ def origin(value: str) -> str:
     return value
 
 
+def chosen_voice(asked: str | None, voices: list[str]) -> str:
+    """The voice the user reads in (--voice): the warm-up's first language, and the keep-warm's voice. The first
+    voice in voices.txt when none is asked for, or one the engine doesn't have."""
+    if asked in voices:
+        return asked
+    if asked is not None:
+        log.warning("unknown voice %r: using %s", asked, voices[0])
+    return voices[0]
+
+
 def main() -> None:
     parser = argparse.ArgumentParser(description="Voisynk's local Kokoro speech engine.")
     parser.add_argument("--port", type=int, default=8787)
@@ -547,6 +571,9 @@ def main() -> None:
                         help="speak a short word after this many idle minutes, so macOS keeps the model in memory")
     parser.add_argument("--models-dir", type=Path, metavar="PATH",
                         help="load the model, config.json and voices/<name>.pt from this folder; nothing is downloaded")
+    parser.add_argument("--voice", metavar="NAME",
+                        help="the voice the user reads in: its language is warmed up first, and it keeps the engine warm "
+                        "(default: the first in voices.txt)")
     args = parser.parse_args()
     handler = logging.StreamHandler()
     handler.setFormatter(LogFormat())
@@ -581,10 +608,11 @@ def main() -> None:
     port = server.server_address[1]  # the real port, also when --port 0 asks for any free one
     # the desktop app parses this line (engine.rs engine_url / is_ready)
     log.info("engine on http://127.0.0.1:%d · device %s · cache %s", port, args.device, cache_dir)
+    voice = chosen_voice(args.voice, voices)
     if not args.no_warm_up:
-        threading.Thread(target=server.warm_up, args=(lambda: kokoro_engine.warm_up(voices),), daemon=True).start()
+        threading.Thread(target=server.warm_up, args=(kokoro_engine.warm_up_steps(voices, voice),), daemon=True).start()
     if args.keep_warm:
-        server.keep_warm(args.keep_warm * 60, lambda: kokoro_engine.keep_warm(voices[0]))
+        server.keep_warm(args.keep_warm * 60, lambda: kokoro_engine.keep_warm(voice))
     # Exit cleanly on SIGTERM too (how a host such as Tauri stops it), so exit handlers run.
     def stop(*_: object) -> None:
         signal.signal(signal.SIGTERM, lambda *_: None)  # a second SIGTERM (pkill + uv, or --exit-with) mustn't interrupt shutdown
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -3)
```

Expected: `Ran 105 tests`, `OK`.

- [ ] **Step 5: Commit**

```bash
git add adapters/speech/kokoro/kokoro_engine.py adapters/speech/kokoro/server.py adapters/speech/kokoro/test_server.py
git commit -m "feat(engine): warm up one language at a time, the user's voice first, and keep warm with that voice"
```

---
### Task 7: The desktop app starts the engine with the user's voice

**Files:**
- Modify: `apps/desktop/src-tauri/src/engine.rs`
- Modify: `apps/desktop/src-tauri/src/lib.rs`

`Engine` keeps the voice (`set_voice`), and each start passes it as `--voice` (none when empty). The app sets it at launch from Settings, and again when Settings' voice changes: it's used from the engine's next start, as it only decides what the engine warms up first. The test hunks sit in `engine.rs`'s `mod tests`, so the two patches touch the same file.

- [ ] **Step 1: Write the failing tests**

Save this as `/tmp/4d-task7-tests.patch` (or anywhere outside the repo) and apply it from the worktree's root with `git apply /tmp/4d-task7-tests.patch`, or make the changes by hand:

````diff
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index e0070a5..4a53d4c 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -669,14 +681,14 @@ mod tests {
 
     #[test]
     fn runs_the_installed_engine_with_its_own_python() {
-        let command = engine_command(&install(), "mps", "tauri://localhost", 4242);
+        let command = engine_command(&install(), "mps", "af_heart", "tauri://localhost", 4242);
         assert_eq!(command.get_program(), "/Data/engines/kokoro/env/bin/python");
         let args: Vec<_> = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect();
         assert_eq!(
             args,
             [
                 "server.py", "--models-dir", "/Data/engines/kokoro/files", "--port", "0", "--device", "mps",
-                "--allow-origin", "tauri://localhost", "--exit-with", "4242", "--keep-warm", "3",
+                "--allow-origin", "tauri://localhost", "--exit-with", "4242", "--keep-warm", "3", "--voice", "af_heart",
             ]
         );
         assert_eq!(command.get_current_dir(), Some(Path::new("/App/Resources/engines/kokoro")));
@@ -684,6 +696,12 @@ mod tests {
         assert_eq!(envs, [("PYTHONDONTWRITEBYTECODE".into(), Some("1".into())), ("PYTHONHOME".into(), None), ("PYTHONPATH".into(), None)]);
     }
 
+    #[test]
+    fn leaves_the_voice_to_the_engine_when_there_is_none() {
+        let command = engine_command(&install(), "mps", "", "tauri://localhost", 4242);
+        assert!(!command.get_args().any(|arg| arg == "--voice"));
+    }
+
     #[test]
     fn lets_setup_progress_through_four_times_a_second() {
         let mut throttle = Throttle::default();
````

- [ ] **Step 2: Run them and see them fail**

```bash
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep -E "^error" | head -2)
```

Expected: `error[E0061]: this function takes 4 arguments but 5 arguments were supplied` (twice).

- [ ] **Step 3: Write the code**

Save this as `/tmp/4d-task7-code.patch` and apply it with `git apply /tmp/4d-task7-code.patch`, or make the changes by hand:

````diff
diff --git a/apps/desktop/src-tauri/src/engine.rs b/apps/desktop/src-tauri/src/engine.rs
index e0070a5..4a53d4c 100644
--- a/apps/desktop/src-tauri/src/engine.rs
+++ b/apps/desktop/src-tauri/src/engine.rs
@@ -116,6 +116,9 @@ pub struct Engine {
     /// The setup threads that may still be running (a cancelled one can outlast the next one's start by a moment),
     /// so quitting can wait for them (`shutdown`). Nothing else is locked under it.
     setup_threads: Arc<Mutex<Vec<thread::JoinHandle<()>>>>,
+    /// The voice the user reads in (--voice): the engine warms its language up first and keeps warm with it. Each
+    /// start takes the current one; "" leaves it to the engine.
+    voice: Arc<Mutex<String>>,
 }
 
 impl Engine {
@@ -140,6 +143,7 @@ impl Engine {
             emitted: Arc::new(Mutex::new(0)),
             log: open_log(log),
             setup_threads: Arc::new(Mutex::new(Vec::new())),
+            voice: Arc::new(Mutex::new(String::new())),
         }
     }
 
@@ -178,6 +182,11 @@ impl Engine {
         self.publish(change);
     }
 
+    /// The voice the user reads in, from the engine's next start on.
+    pub fn set_voice(&self, voice: &str) {
+        *self.voice.lock().unwrap() = voice.to_string();
+    }
+
     /// Stop any running engine (or setup), then set it up if needed and start it on `device` ("auto", "cpu" or
     /// "mps"). Stopping can take 5 s, so the app calls this off the main thread (except at launch, when nothing
     /// runs yet).
@@ -335,7 +344,8 @@ impl Engine {
     /// engine running; `inner` isn't held yet.
     fn spawn(&self, install: &Install, device: &str) {
         self.note("── Starting the speech engine ──");
-        let spawned = engine_command(install, device, &self.origin, std::process::id())
+        let voice = self.voice.lock().unwrap().clone();
+        let spawned = engine_command(install, device, &voice, &self.origin, std::process::id())
             .spawn()
             .map_err(|err| format!("Couldn't start the speech engine: {err}. Repair installs it again."));
         let mut inner = self.inner.lock().unwrap();
@@ -529,8 +539,9 @@ impl Throttle {
     }
 }
 
-/// The installed engine on `device`: its own Python running the catalog's arguments, then the app's.
-pub fn engine_command(install: &Install, device: &str, origin: &str, app_pid: u32) -> Command {
+/// The installed engine on `device`, warmed up and kept warm with `voice` ("": the engine's first): its own Python
+/// running the catalog's arguments, then the app's.
+pub fn engine_command(install: &Install, device: &str, voice: &str, origin: &str, app_pid: u32) -> Command {
     let mut command = Command::new(install.interpreter());
     command
         .args(catalog::run_args(&install.platform.run, &install.files()))
@@ -538,6 +549,7 @@ pub fn engine_command(install: &Install, device: &str, origin: &str, app_pid: u3
         // --keep-warm: macOS pages an idle engine out, and the next reading would wait seconds for it.
         .args(["--port", "0", "--device", device, "--allow-origin", origin, "--exit-with", &app_pid.to_string()])
         .args(["--keep-warm", KEEP_WARM_MINUTES])
+        .args(if voice.is_empty() { vec![] } else { vec!["--voice", voice] })
         .current_dir(&install.source)
         // The environment's own Python and packages, whatever the user's shell sets.
         .env_remove("PYTHONHOME")
diff --git a/apps/desktop/src-tauri/src/lib.rs b/apps/desktop/src-tauri/src/lib.rs
index 707ab82..98ac215 100644
--- a/apps/desktop/src-tauri/src/lib.rs
+++ b/apps/desktop/src-tauri/src/lib.rs
@@ -684,6 +684,10 @@ fn update_settings(app: AppHandle, state: State<AppState>, next: Settings) -> Re
             let _ = pick_item.set_accelerator(Some(&keys.pick_from_screen));
         });
     }
+    // Taken at the engine's next start: it only decides what the engine warms up first.
+    if previous.voice != saved.voice {
+        state.engine.set_voice(&saved.voice);
+    }
     if previous.device != saved.device {
         restart_engine_in_background(&app);
     }
@@ -936,6 +940,7 @@ pub fn run() {
             } else {
                 spend_launch_activation(&handle);
             }
+            engine.set_voice(&settings.voice);
             engine.start(&settings.device);
             Ok(())
         })
````

- [ ] **Step 4: Run them and see them pass**

```bash
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep -E "^error|test result" | head -1 && cargo clippy -q --all-targets)
```

Expected: `test result: ok. 95 passed`, clippy prints nothing.

- [ ] **Step 5: Commit**

```bash
git add apps/desktop/src-tauri/src/engine.rs apps/desktop/src-tauri/src/lib.rs
git commit -m "feat(desktop): start the engine with the voice from Settings"
```

---
### Task 8: The user's check on the Mac, and the decision log

- [ ] **Step 1: Every suite**

```bash
(cd core && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd adapters/speech/kokoro && .venv/bin/python -m unittest 2>&1 | tail -1)
(cd apps/desktop/src-tauri && cargo test -q 2>&1 | grep "test result" | head -1 && cargo clippy -q --all-targets)
(cd apps/desktop && npx vitest run 2>&1 | grep "Tests " && npx tsc --noEmit -p . && echo tsc ok)
(cd interfaces/browser && npx vitest run 2>&1 | grep "Tests ")
```

Expected: Core 349 and tsc ok; engine OK (105); Rust 95 and clippy silent; desktop 66 and tsc ok; browser 19.

- [ ] **Step 2: The user checks on the Mac** (quit the running dev app, then `npm run tauri dev` in `apps/desktop`, from the worktree)

1. The engine log (`~/Library/Logs/Voisynk Dev/engine.log`) shows `warm-up done` before `warmed language 'b'`, and the first ⌥Space after launch reads sooner than before.
2. Start a long reading, then Settings → Clear cache while it plays: after a short buffering it carries on at the same place.
3. Start a reading, then at once another one (⌥Space on other text): the new one starts sooner than before.
4. Click a word a few paragraphs ahead: the wait is shorter.
5. Read a long sentence without commas (e.g. "Like most Spring Getting Started guides you can start from scratch and complete each step or you can bypass basic setup steps that are already familiar to you."): no break in the middle.
6. Read "Home · About · Contact" and text copied from a Chrome page with icons: no "dot", no strange sound.

- [ ] **Step 3: Fix what the check finds**, each with its test, and add a row to the table below for each change.

- [ ] **Step 4: Add §27 to `TECHNICAL_DECISION.md`** (after §26): missing audio made again from the piece on (the reader, `remake`, `?made=` addresses), 250-character pieces and clause-only cuts (with the engine-log timings), the text cleanup, the warm-up in steps with `--voice`; what's open; "Closed from §24: the reader re-requesting a missing piece" and "Closed from FINDINGS §7g/§7h: …".

- [ ] **Step 5: Commit**

```bash
git add TECHNICAL_DECISION.md docs
git commit -m "docs: reading quality, §27"
```

Then finishing (superpowers:finishing-a-development-branch): push the branch and hand the user the pull/new link and the PR description (no gh CLI; no attribution).

---

## What changed while executing

| Task | Commit | Change |
| --- | --- | --- |
| 1 | 0bc0ac7 | Review: two assertions pin the 400-character bounds (a clause ending past 400 doesn't count; a 600-character sentence with no space is taken whole); comments say exactly when a space is cut at. |
| 2–7 | — | The auto-mode permission check refused the implementer subagent from Task 2 on; the controller applied each task's patches itself (tests, see them fail, code, see them pass, commit), and each commit was checked byte-identical to the prototype. Reviews still ran as subagents. |
| 4 | cac10fd | Review: a move with nothing held (e.g. a piece made again, then the engine failing) ended "paused" with a play button that did nothing; it now ends empty with the error, as before 4d. Also: a stopped Reader stays stopped while its piece is made again; the word to go back to comes from `placeOfCurrentWord`; a piece that played through may be made again if its audio goes again. |
| 6–7 | 7f472ca | Review: `--voice=NAME` as one argument (a voice starting with "-" can't be read as an option); `is_ready`'s test pins that the later warm-up lines don't count; the warm-up docstring claims only one waiting request goes first; the hand-off test gets a longer gap; README and the endpoint list mention `--voice` and `?made=`. |
