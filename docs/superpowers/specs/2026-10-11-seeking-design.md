# Seeking: Click a Word, Sentence Skip, Keyboard

> Status: Approved design
> Date: 2026-10-11
> Experiment feature (Day 3 page). Builds on the timed-word pipeline (`mapWords`, `wordAt`, speakable text).

## Goal

Let the listener move around while reading:
- click a word to read from there
- step back and forward by sentence
- do both from the keyboard

## Decisions

| Decision | Choice |
| --- | --- |
| Ways to move | **A** click a word, **B** previous/next sentence, **E** keyboard shortcuts. Second-based skips and paragraph jumps are out of scope. |
| Clicking a word | Jumps there **and starts playing** (if paused or stopped). While playing, it just jumps. |
| Sentence source | Split the **speakable** text (what's spoken) into sentences, with every line break also a boundary. It doesn't depend on the engine, and headings, list items, code lines and summaries are their own units. |
| "Previous" | Music-player convention: more than 1 s into the current sentence → restart it; otherwise → the sentence before. |

## Units

### `src/sentences.ts`

```ts
/** Index of the first timed word of each sentence, ascending. */
export function sentenceStarts(speakable: string, words: readonly MappedWord[]): number[];
```

- `words` are positioned in the **speakable** text (the output of `mapWords(st.speakable, …)`), not the source.
- **Boundaries:**
  - every segment start from `Intl.Segmenter("en", { granularity: "sentence" })` on `speakable`
  - every line start (the offset after each `\n`)
- **Guards:** the browser's splitter breaks after "Dr."/"Mrs." before a capitalized name, and after a list number ("1. Run it"). A splitter boundary is dropped if the text just before it (trailing whitespace ignored; only the last 40 characters are examined, so this stays linear) ends with:
  - a known abbreviation, or
  - a list number alone at the start of a line (`\n` + optional spaces + `\d{1,9}[.)]`).
- **Abbreviation list** (case-sensitive, so ordinary words like "20 ms." still end a sentence; the abbreviation may follow any non-letter, including a quote or bracket): `Dr.`, `Mr.`, `Mrs.`, `Ms.`, `St.`, `Prof.`, `Inc.`, `Ltd.`, `vs.`, `etc.`, `e.g.`, `i.e.`, `a.m.`, `p.m.`, and the month abbreviations `Jan.`–`Dec.`. Line-start boundaries are never dropped.
- **First word of a sentence:** each boundary becomes the index of the first word with `charStart >= boundary`. Unmapped words (`charStart < 0`) are skipped.
- **Result:** sorted, unique indices. `0` is always included when there are words, and `[]` is returned when there are none.

### `src/seek.ts`

```ts
export const RESTART_THRESHOLD = 1; // seconds

/** Word to jump to for "previous sentence" at playback time `time`. */
export function previousSentence(starts: readonly number[], words: readonly TimedWord[], time: number): number;

/** Word to jump to for "next sentence", or null when already in the last sentence. */
export function nextSentence(starts: readonly number[], words: readonly TimedWord[], time: number): number | null;
```

- **Current sentence:** the last start whose word's `start <= time`. Before the first word, it is the first sentence.
- **`previousSentence`:**
  - if `time - start(current) > RESTART_THRESHOLD`, it returns the current sentence's first word
  - otherwise it returns the previous sentence's first word
  - on the first sentence it returns that sentence
  - with no words it returns `0`, which the caller ignores
- **`nextSentence`:** the first start whose word's `start > time`, or `null` if there is none.

## Page (`main.ts`, `index.html`)

**State:** `load()` keeps `spokenWords = mapWords(st.speakable, result.words)`, computes `starts = sentenceStarts(st.speakable, spokenWords)`, and then sets `words` from `toSourceWords(st, spokenWords)` as now. A stale load resets `starts` to `[]`.

**`seekTo(index)`:**
- sets `audio.currentTime = words[index].start`
- then calls `highlight(wordAt(words, audio.currentTime))` immediately, so the highlight moves even while paused
- does nothing when no words are loaded

**Click a word:**
- `render` stores, on each span, the index of the **first** word that maps to it (`span.dataset.word`).
- A click handler on `#text` ignores clicks that end a text selection. Otherwise it finds the clicked span, calls `seekTo(Number(span.dataset.word))`, and plays if audio is paused.
- Spans get `cursor: pointer` and a subtle hover underline.

**Buttons:** "⏮ Sentence" (`#prev`) goes before Play and "Sentence ⏭" (`#next`) after it, with Stop last. Their tooltips name the keys. They call `seekTo(previousSentence(...))` and `seekTo(nextSentence(...))`, the latter only when it's not null. The play state is unchanged.

**Keys** on `document`:
- **Space**: play/pause
- **ArrowLeft**: previous sentence
- **ArrowRight**: next sentence

Keys are ignored:
- when auto-repeating (a held key)
- with a modifier (Cmd, Ctrl or Alt)
- when the event target is inside a `select`, `input` or `textarea`, so dropdowns and the checkbox keep their own keys

Space on a focused button is left to the button: its native click toggles or seeks. The arrows work everywhere else, including after clicking a button. `preventDefault()` stops page scrolling.

## Testing (Vitest)

**`sentences.test.ts`:**
- two sentences on one line
- line breaks as boundaries (a heading line, code lines)
- `Dr. Smith arrived.` stays one sentence, and so does `e.g. this`
- a summary piece line is its own sentence
- unmapped words are skipped when choosing a sentence's first word
- empty input gives `[]`
- a list number at a line start doesn't split its item (`1. Run it` is one sentence)
- real samples: `long.txt`, run through `toSpeakable`, gives one start per sentence (12), with mapped stand-in words

**`seek.test.ts`:**
- previous: restarts after 1 s, goes back within 1 s, stays put on the first sentence
- previous and next before the first word
- next: moves forward; returns `null` in the last sentence

## Success Criteria

1. All tests pass.
2. You confirm on the page:
   - clicking any word jumps there and plays
   - ⏮ and ⏭ step by sentence, including through code blocks and the README
   - ⏮ restarts the current sentence, and a quick second press goes back one more
   - Space, ← and → work
   - the highlight stays in sync after every jump, even while paused
3. `FINDINGS.md` gets a "Seeking" section.

## Out of Scope

Paragraph and section jumps, ±N-second skips, a progress bar or scrubber, and remembering the playback position.
