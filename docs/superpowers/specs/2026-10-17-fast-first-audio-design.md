# Core: Fast First Audio

> Status: Approved design
> Date: 2026-10-17
> Core sub-project 3b, between the speech engine boundary (`2026-10-15-speech-engine-design.md`) and the desktop app. Builds on the Reader (`2026-10-14-core-reader-design.md`).

## Goal

Start reading within about 1.5 s of pressing Read, on any machine, with or without a GPU. Today the whole text is synthesized before anything plays: about 15% of the audio length on the CPU and 6–11% on the Apple GPU, so a long pasted text waits 8–20 s.

Instead, Core cuts the text into pieces at sentence ends. The first piece is short, playback starts as soon as it's ready, and the rest is generated in the background while it plays.

## Measured (Kokoro 0.9.4, warm, `af_heart`)

| Measure | CPU | Apple GPU (MPS) |
| --- | --- | --- |
| Speed | 0.15–0.21× real time | 0.06–0.11× real time |
| A short sentence (`hello`, 2.3 s of audio) | about 0.5 s | about 0.3 s |
| Speaking rate | about 15 characters of speakable text per second of audio | same |

A 100-character piece is about 7 s of audio: about 1–1.5 s on the CPU. Once the first piece plays, each later piece (at most twice the previous one's length) is made faster than the previous one plays, up to about 2.4× speed on the CPU.

## Decisions

| Decision | Choice |
| --- | --- |
| What keeps generating | **The whole text, in order, in the background.** A seek jumps the queue. Opening another text or voice cancels the rest. |
| Skipping to text that isn't made yet | **Jump there and wait briefly.** The target is highlighted at once, the Reader shows `"buffering"`, and that sentence is made next, then playback starts from the exact word. The skipped stretch is filled in afterwards. |
| Joins between pieces | **A slightly longer pause at some sentence ends is acceptable.** Pieces are ordinary WAV files played back to back, with the next one preloaded. Speed changes keep the pitch. Inaudible joins (MediaSource with Opus or AAC) stay possible later behind the same interfaces. |
| Where the pieces are cut and scheduled | **In Core**, on top of the existing `SpeechEngine.synthesize`. The engine is unchanged, each piece is cached on its own, and cancelling means not asking for the rest. Works for any future engine. |

## Layout

```text
core/src/
├── search.ts               # NEW: firstNot(), the one binary search the new code shares
├── text/sentences.ts       # exports sentenceBoundaries(text) (the existing boundaries()) and sentenceStartsAt()
├── text/speakable/map.ts   # + spokenOffsetOf() (+ test)
├── timing/
│   ├── place.ts            # NEW: placeWords(): one piece's timings on the whole text (+ test)
│   └── timeline.ts         # buildTimeline() now places the whole text with placeWords()
├── speech/
│   ├── pieces.ts           # NEW: cutPiece(): where the next piece ends (+ test)
│   ├── document.ts         # NEW: createSpeechDocument(): makes pieces in the background (+ test)
│   ├── prepare.ts          # DELETED (+ test): replaced by the document
│   └── types.ts            # + SpeechPiece, SpeechDocument
├── reader/
│   ├── types.ts            # AudioPort.preload; ReaderState and Reader take a document
│   ├── reader.ts           # plays a document piece by piece (+ test)
│   ├── fakeAudio.ts        # records preload calls
│   └── fakeDocument.ts     # NEW: a SpeechDocument for tests, whose pieces appear when the test makes them
└── index.ts                # exports the new API, drops prepareSpeech
experiments/day3-timing/web/src/
├── htmlAudio.ts            # preload(): fetches the next audio into the browser cache
└── main.ts                 # one plain-text render, CSS highlights, caret click-to-seek, documents
```

`Piece` already names a detector's output in `text/speakable/types.ts`, so the new type is `SpeechPiece`.

## Core API

```ts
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
  /** Make the text at `offset` next. Does nothing if it's made, or for an offset outside the text. */
  need(offset: number): void;
  /** Called after each change: a piece made, the status changed. Returns an unsubscribe function. A listener that throws doesn't stop the document; its error is reported as an unhandled rejection. */
  onChange(listener: () => void): () => void;
  /** Stop making pieces. A request in flight is left to finish; its answer is ignored. */
  cancel(): void;
}

/**
 * Make the speakable text and start making pieces as soon as the current task is done, so a need() made straight away
 * (e.g. by reader.replace, keeping the place) decides where the first run starts. Throws Error("Nothing to read.") when the
 * speakable text has no letter or digit (the existing rule), without calling the engine.
 */
export function createSpeechDocument(
  engine: SpeechEngine,
  source: string,
  options: { voice: string; format?: SourceFormat },
): SpeechDocument;

/**
 * Speakable offset for a source-text offset (e.g. a click). Inside a verbatim segment, the matching offset;
 * inside a technical piece, the piece's spoken start; between segments, the next segment's spoken start;
 * after the last segment, the speakable text's length.
 */
export function spokenOffsetOf(speakable: SpeakableText, sourceOffset: number): number;
```

### Cutting pieces (`cutPiece`)

`cutPiece(text, boundaries, from, to, size)` returns where a piece starting at `from` ends, never past `to`:

1. **Whole sentences:** the last sentence boundary `b` with `from < b <= min(from + size, to)`, so the piece holds as many whole sentences as fit.
2. **One long sentence:** if no boundary fits, the piece is cut inside the first sentence. The cut goes after the last `,` `;` `:` or `—` followed by whitespace in `(from, from + size]`. Failing that, it goes at the last whitespace in that window. A no-break space is never a cut, so "10 km" stays together. Failing that (one huge token), the piece is the whole sentence.
3. **Nothing to say:** a piece whose text has no letter or digit keeps extending by the same rules until it does. If what remains after the piece up to `to` has no letter or digit, the piece takes it too.

`to` is the end of the text or the start of the next made piece, so a piece never overlaps one already made. Sentence boundaries are computed once per document with `sentenceBoundaries`.

**Sizes:** a run's first piece is at most `FIRST_PIECE` (100) characters. Each next piece is at most `nextSize(length)`: twice the actual length of the piece before, at least 100 and at most `MAX_PIECE` (400). Sizing by the actual length matters because a piece can be much shorter than its limit, for example a heading before a long sentence. A limit based only on the step would follow it with a piece several times longer, and playback would stall. (After a very short piece, the floor of 100 can still buffer briefly.)
- **The cap:** the engine finishes a request it has started even when the page moves on. 400 characters is at most about 5 s on the CPU, which bounds how long a new text or voice can wait behind an old piece.

### Making pieces (the document)

- **One request at a time,** through `engine.synthesize({ text: speakable.slice(start, end).trim(), voice })`.
- **Runs:**
  - Making starts a run at `textStart`.
  - Each next piece continues the current run from where its last piece ended, at the next size.
  - A run skips over pieces already made and goes on after them, keeping its size. When it reaches `textEnd`, making goes back to the earliest unmade stretch and fills it at size 400. (So after a seek, making stays ahead of the listener rather than going back to fill gaps behind them.)
  - When everything is made, the status is `"done"`.
- **`need(offset)`:** for an offset in unmade text, a new run starts at the latest sentence boundary at or before `offset`, but not before the start of that unmade stretch. It becomes the current run and starts with a piece of at most `FIRST_PIECE`. A request already in flight still finishes, and its piece is kept; an offset inside it needs nothing more. The stretch starts after the last piece before `offset`, made or in flight. If the text between the stretch's start and that boundary has nothing to say, or the run's own part of the stretch has nothing to say (a `---` line right before a made piece), the run starts at the stretch's start instead, so unmade text always has something to say.
- **`cancel()`:** status `"cancelled"`. Nothing new is requested, and the in-flight answer is ignored; the engine still caches it.
- **Failure:** the first rejected request sets status `"failed"` and `error()`, and nothing more is requested. Made pieces stay usable. Pressing Read again makes a new document, whose already-made pieces come straight from the engine's cache.
- **Placement (`placeWords`):**
  - `mapWords` aligns the piece's words against the trimmed piece text, and the offsets are shifted by where that text starts in the speakable text.
  - `toSourceWords` then maps them to the source using only the speakable segments that overlap the piece, found by binary search. So the work per piece is proportional to the piece, not the whole text, which removes the superlinear cost of building a huge timeline (FINDINGS §7f).
  - `sentenceStarts` come from the document's boundaries within the piece. A piece cut inside a long sentence counts as starting a sentence, for skips and highlighting.
  - A word's `start` and `end` stay relative to its piece's audio.

## Reader

### API changes

| Before | After |
| --- | --- |
| `load(timeline, source)` | `load(document)`. `"loading"` until the piece at `textStart` is made and its audio loaded, then `"stopped"`. If the document fails first, it ends like a failed audio load today: `"empty"`, with the error. |
| `replace(timeline, source)` | `replace(document)`. `"loading"` until the new speech lands. It keeps the place: the last placed word at or before the current one (its piece's start if none of those is placed; `textStart` when there's no current word; or the pending target while buffering or moving). It calls `document.need()` there, then continues from the first word at or after that offset, keeping play, pause or a pending stop. The existing rules for play, pause and stop during a pending replace still apply. |
| `seekToWord(index)` | `seekTo(spokenOffset)`. Moves to the first word at or after the offset; unless playing, the status becomes `"paused"`. Does nothing while empty or loading, or for an offset outside the text. |
| `currentTime()` | Removed: positions are text offsets now. |
| `ReaderState.timeline` | `ReaderState.document` |
| `ReaderState.currentWord: number` | `currentWord: TimelineWord \| null` |
| `ReaderState.currentSentence: number` | `currentSentence: { spoken: Range; source: Range \| null } \| null`: from the sentence's first word to its last placed word |
| `ReaderStatus` | adds `"buffering"`: playback or a seek wants text whose piece isn't made yet |

`AudioPort` gains `preload(source: AudioSource): void`: a hint that `source` is probably the next `load()`. The port may ignore it.

**Ownership:** the Reader cancels the document it holds when it's replaced, unloaded or disposed, and when a newer `load` supersedes it.

### Behaviour

- **Position:** the made piece being played plus the audio time within it. Word lookups (`wordAt`), the restart threshold and sentence skips use the piece's `words` and `sentenceStarts`.
- **Preloading:** while a piece plays, the Reader calls `port.preload()` with the next piece's audio as soon as that piece is made.
- **End of a piece:**
  - If the next piece is made, the Reader loads it and plays on. The browser reports a pause just before the end, so the status reads `"paused"` briefly, then `"playing"` again.
  - If the next piece isn't made, the status becomes `"buffering"` and the Reader calls `need()` at the piece's end.
  - At the end of the last piece (`end === textEnd`), the status becomes `"ended"`.
- **Unmade targets** (`seekTo`, a sentence skip, or a piece's end; a `replace` shows `"loading"` instead):
  - The status becomes `"buffering"` if playing was wanted, else `"paused"`. `currentWord` and `currentSentence` are null until the piece arrives (the page highlights a clicked word itself), and the Reader calls `document.need(target)`.
  - When the piece arrives, the Reader loads it, seeks to the first word at or after the target, and plays if playing was wanted (the status reads `"paused"` briefly until the audio reports playing). Otherwise the status becomes `"paused"`.
  - `pause()` while buffering gives `"paused"` at that spot. The piece is still loaded when it arrives, so a later play starts at once.
- **Sentence skips:**
  - **Next sentence:** the next sentence start in this piece, else the next piece's first word, which may mean buffering. It does nothing in the text's last sentence.
  - **Previous sentence:** the existing rule within the piece. From a piece's first sentence (and not past the restart threshold), it goes to the previous piece's last sentence, buffering if that piece isn't made; it then lands on the start of the sentence that ends just before the current piece.
- **Stop:** back to the beginning: the piece at `textStart`, time 0, `"stopped"`. From `"ended"`, `play()` starts again at the beginning.
- **Speed:** applied to every piece that's loaded.
- **Stop during a replace:** the new speech starts stopped at the beginning: the Reader asks the new document for `textStart` (still `"loading"`), and an older landing of the old place is dropped. A stop that waits for an unmade first piece shows `"stopped"` meanwhile.
- **Audio events while moving:** an `"error"` from audio being replaced is ignored, and a `"playing"` (e.g. a media key) while waiting is paused, so nothing plays behind `"buffering"`. `pause()` while a made piece's audio loads shows `"paused"` at once.
- **A failed document:** when playback or a seek needs unmade text, the status becomes `"paused"` at that spot with the document's error in `error`. When the Reader was on a loaded piece, that piece stays loaded, so play and the sentence skips still work; seeks into made pieces work either way.
- **A piece's audio fails to load:** as for any failed audio load, the status becomes `"empty"` with the error, and the document is cancelled.
- **Superseded during a notification:** if a listener starts a newer load or replace while a piece lands, the older landing stops there: it neither plays nor settles the newer promise. If a listener only moves on (a seek, a skip), the landing still settles its own load or replace.

## Page changes (experiment)

- **Rendering:** the source text is drawn once, as plain text.
  - The current word and sentence are highlighted with the CSS Custom Highlight API: `CSS.highlights` with `Range`s over the text node, at `currentWord.source` and `currentSentence.source`. The word is yellow; the sentence is a faint grey, so the word always stands out (the old page showed the word only).
  - Nothing re-renders as pieces arrive.
  - While the Reader buffers toward a clicked word, the page highlights that word (the run of non-spaces around the click) itself.
- **Click-to-seek:** `document.caretPositionFromPoint` gives the source offset; a caret just after a word (a click on its last letter's right half) steps back onto it. The seek starts at the clicked word's start (`spokenOffsetOf`, then `reader.seekTo`, which lands on the first word at or after it), for made and unmade text alike. Clicks while loading are ignored.
- **Play/pause:** the button and Space pause while buffering too.
- **Opening text:** `createSpeechDocument`, then `reader.load(document)`. "Generating speech…" shows until the Reader leaves `"loading"`. A synchronous "Nothing to read." goes through the existing failure path.
- **Changing voice:** a new document in the new voice, passed to `reader.replace`.
- **Status line:** "Buffering…" while the status is `"buffering"`.
- **Unmapped list:** each arriving piece adds its words that have no source range.
- **Console:** `first audio in X (voice)` when the first piece's audio is loaded, and `all speech in Y (N pieces)` when the document is done.
- **Unchanged:** the controls and keyboard, the spoken-text toggle, the voices request, and the error box rules.

**HTML audio adapter:**
- `preload(source)` sets `src` and `preload = "auto"` on a second, hidden `Audio` element. That fetches the file into the browser cache (the engine marks audio as never changing), so the next `load(source)` on the real element is served from the cache. `load()` itself is unchanged, and no event wiring moves between elements.

**Engine:** no changes. Each piece is an ordinary `/api/speech` request, logged as a `miss` or a `hit`.

## Testing

All tests use the existing fake audio and a fake engine whose answers the test releases one by one.

- **`pieces.test.ts`:**
  - whole sentences up to the size
  - `nextSize`, and sizes across a run growing from each piece's actual length, including after a short heading
  - cuts at a comma, at a space, and none for a huge token
  - text with nothing to say joining its neighbour, including at the end
  - never past `to`
- **`place.test.ts`:**
  - placing every piece of a text gives the same `spoken` and `source` ranges as `buildTimeline` on the whole text, when the fake engine reports the same words
  - only overlapping segments are consulted
- **`document.test.ts`:**
  - requests go one at a time, in order, with the right text and sizes
  - `need()` starts a new run and its piece comes next; the in-flight piece is kept, and `need()` inside it changes nothing
  - no request ever has nothing to say, even when `need()` lands just past the piece in flight
  - gap filling stays at full size after a short gap piece
  - listeners may call `need()`, `cancel()` or unsubscribe during a notification, and a throwing listener doesn't stop the document
  - gaps are filled after a run ends, and the status ends `"done"`
  - `cancel()` ignores a late answer and requests nothing more
  - a failure stops the document and keeps made pieces
  - "Nothing to read." throws without a request
  - `onChange` fires once per change
- **`reader.test.ts`:**
  - loading waits for the first piece
  - play continues across pieces, and `preload` is called for the next one
  - buffering at a piece's end, then playing on when it arrives
  - `seekTo` into unmade text: buffering, `need()`, and landing on the exact word
  - pausing while buffering
  - sentence skips across pieces, both ways
  - `replace` mid-piece keeps the place via `need()`
  - stop and replay after the end
  - a failed document while playing and on a seek
  - the old document is cancelled on load, replace, unload and dispose
  - the existing behaviours, rewritten for documents

## Verification (before calling it done)

1. Root `npm test` and `npm run typecheck` pass, including Core's no-DOM typecheck. The engine's Python tests still pass.
2. **First audio and completeness, with the real engine:** a script (`out/.verify/first_audio.mts`, run with `npx tsx`) reads all 7 samples through `createSpeechDocument` and the live engine, with the engine on `--device cpu` and then on the default device, each warm and with a fresh cache. For each sample it prints the time to the first piece and checks:
   - **First audio:** most samples about 1 s on the CPU, and none over about 2.5 s. A first sentence that speaks long takes longer: `messy`'s 92 characters speak for 9 s.
   - **Completeness:** no more words unmapped than with the whole-text reference in `out/`, and a total audio length within about 10% of that reference's. Word timings are not compared exactly, because synthesizing sentence by sentence shifts them slightly.
3. **The page's console** shows `first audio in X` and `all speech in Y (N pieces)` for each text.
4. **You listen in Chrome:**
   - first audio on a long pasted text
   - the joins
   - clicking far ahead right after pressing Read
   - a voice switch mid-text
   - sentence skips across pieces
   - Stop, replay after the end, and speed
   - stopping the engine mid-text: made pieces still play, then the error appears

## Docs

- **TECHNICAL_DECISION.md:** a dated note: reading in pieces, why the cut is in Core and not the engine, the sizes, and the join trade-off.
- **FINDINGS §7g:** first-audio times on CPU and GPU, how the joins sound, and the cost of piecewise placement on large texts.

## Out of scope

- Inaudible joins (MediaSource with Opus or AAC, or Web Audio with pitch correction).
- Cancelling inside the engine, and parallel requests.
- A duration or progress bar, and dimming unmade text.
- Remembering a document across page loads.
- Packaging.
