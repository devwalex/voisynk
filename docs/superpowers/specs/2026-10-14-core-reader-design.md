# Core: Reader

> Status: Approved design
> Date: 2026-10-14
> Core sub-project 2 of 4. Builds on sub-project 1, the text and timing library (`docs/superpowers/specs/2026-10-13-core-text-timing-design.md`).

## Goal

Add the Reader to `@voisynk/core`. The Reader handles playback, reading state and change notifications for one loaded document. It drives audio through a small port, so Core never touches a platform audio API.

The Day 3 page then uses the Reader instead of doing this work by hand. Today the page handles play, pause, stop, seeking, sentence skipping, speed, the frame loop, load races, and keeping its place when the voice changes.

## Decisions

| Decision | Choice |
| --- | --- |
| Audio per reading session | **One timeline plus one audio source per document.** Segmented or streamed audio is left to sub-project 3, which will decide it once there are latency measurements. The Reader shouldn't make segments impossible later, but it doesn't model them. |
| Keeping the place on a voice switch | **Part of the Reader**, as `replace(timeline, source)`. It keeps the place by speakable offset, keeps play or pause, and survives several quick replaces in a row. |
| How UIs observe the Reader | **State snapshots.** `getState()` returns an immutable snapshot, and `subscribe(listener)` fires only when something in it changes. This fits React's `useSyncExternalStore` directly; the DOM page compares old and new snapshots. There are no named events. |
| Audio boundary | **One `AudioPort`, which also reports time.** The adapter fires `"tick"` at its own frame rate while playing: `requestAnimationFrame` in the browser, a timer elsewhere. |
| Style | `createReader(port)` returns a plain object. No classes, matching the rest of Core. |
| Layering | Dependencies point one way: `reader → timing → text → words`. A new leaf module, `words.ts`, holds the word types that `text/` and `timing/` share. |

## Layout

```text
core/src/
├── index.ts          # adds the Reader exports
├── words.ts          # NEW: TimedWord, MappedWord, Range (moved out of timing/types.ts)
├── text/
│   ├── sentences.ts            # imports MappedWord from ../words
│   └── speakable/map.ts        # imports MappedWord from ../../words
├── timing/
│   ├── types.ts      # SpeechTiming, TimelineWord, Timeline; imports its word types from ../words
│   └── timeline.ts   # adds an internal sentenceAt(timeline, wordIndex)
└── reader/
    ├── types.ts      # AudioSource, AudioEvent, AudioPort, ReaderState, Reader
    ├── reader.ts     # createReader
    ├── fakeAudio.ts  # test helper, not exported (+ fakeAudio.test.ts)
    └── reader.test.ts

experiments/day3-timing/web/src/
├── htmlAudio.ts      # NEW: createHtmlAudio(el): AudioPort
└── main.ts           # drives everything through the Reader
```

- **The `words.ts` move is a pure refactor and comes first.**
  - Only type locations and imports change.
  - The existing 189 Core tests and 2 experiment tests must pass unchanged.
  - `index.ts` keeps exporting `TimedWord` and `Range`, now from `./words`.
  - After the move, nothing under `text/` imports from `timing/`.
- **New public exports:** `createReader`, plus the types `Reader`, `ReaderState`, `ReaderStatus`, `AudioPort`, `AudioEvent` and `AudioSource`.
- **Not exported:** `fakeAudio.ts` and `sentenceAt`.
- **`fakeAudio.ts` lives in `src/`,** so Core's no-DOM source typecheck covers it.

## Public API

```ts
/** Something the audio adapter can load: a URL today. Sub-project 3 may widen this. */
export type AudioSource = string;

/**
 * - "empty": nothing loaded. "loading": audio on its way.
 * - "stopped": loaded and not playing, at the beginning with no current word.
 * - "playing".
 * - "paused": loaded and not playing, somewhere after the beginning (after a pause or a seek).
 * - "ended": the audio played to its end; play() starts again from the beginning.
 */
export type ReaderStatus = "empty" | "loading" | "stopped" | "playing" | "paused" | "ended";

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

export interface Reader {
  getState(): ReaderState;
  /** Calls `listener` with each new snapshot. Returns an unsubscribe function. */
  subscribe(listener: (state: ReaderState) => void): () => void;
  /** Current audio time in seconds (0 when empty). Not part of the state, so ticks don't spam listeners. */
  currentTime(): number;

  load(timeline: Timeline, source: AudioSource): Promise<void>;
  replace(timeline: Timeline, source: AudioSource): Promise<void>;
  play(): void;
  pause(): void;
  stop(): void;
  seekToWord(index: number): void;
  previousSentence(): void;
  nextSentence(): void;
  setSpeed(rate: number): void;
  dispose(): void;
}

export function createReader(audio: AudioPort): Reader;
```

- There is no separate `resume()`, because `play()` resumes.
- There is no `toggle()`. UIs choose `play()` or `pause()` from `status`.

### The audio port

```ts
export type AudioEvent =
  | { type: "playing" }
  | { type: "paused" }
  | { type: "ended" }
  /** Fired only while playing, at the adapter's frame rate. */
  | { type: "tick" }
  /** A failure during playback (not during load or play, which reject instead). */
  | { type: "error"; message: string };

/** Events may arrive during a call (e.g. "playing" inside play()) or later; the Reader handles both. */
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
```

## Behavior

### Sources of truth

- **From the audio's events:** `"playing"`, `"paused"` and `"ended"`. The state stays honest when the operating system pauses audio or blocks autoplay.
- **Set by the Reader:** `"empty"`, `"loading"`, `"stopped"`, `currentWord` and `currentSentence`. One exception: a seek while not playing sets `"paused"` itself, because the audio is then paused at the new place. `"stopped"` always means at the beginning with no current word.

### How audio events change the state

| Event | Effect |
| --- | --- |
| `playing` | `status = "playing"`, unless the status is `"empty"` or `"loading"`. |
| `paused` | `status = "paused"`, only if the status is `"playing"`. So a `stop()` stays `"stopped"`, and the pause that a load issues doesn't change `"loading"`. |
| `ended` | `status = "ended"`, unless the status is `"empty"` or `"loading"`. `currentWord` stays on the last word reached. |
| `tick` | Ignored unless the status is `"playing"`, since an adapter may still tick briefly after a load or pause. Otherwise `w = wordAt(timeline, audio.currentTime())`. If `w` differs from `currentWord`, set `currentWord = w` and `currentSentence = sentenceAt(timeline, w)`. |
| `error` | `error = message`, and `status = "paused"` if it was `"playing"`. |

### Commands

| Command | Behavior |
| --- | --- |
| `play()` | Does nothing when the status is `"empty"`, or `"loading"` for an ordinary load. During a replace, it marks the resume point as playing, so the new speech starts playing. Otherwise it clears `error`; from `"ended"` it also seeks to 0 and resets `currentWord` and `currentSentence` to -1, in the same snapshot. Then it calls `audio.play()`. If that rejects, and no newer load or `dispose` has happened since, it sets `error` and leaves the status alone. |
| `pause()` | Does nothing when the status is `"empty"`, or `"loading"` for an ordinary load. During a replace, it marks the resume point as not playing, so the new speech starts paused. Otherwise it calls `audio.pause()`, and the `"paused"` event then updates the status. |
| `stop()` | Does nothing when the status is `"empty"`, or `"loading"` for an ordinary load. During a replace, it resets the resume point to the beginning, not playing, so the new speech starts stopped at 0. Otherwise it first sets `status = "stopped"`, `currentWord = -1` and `currentSentence = -1`, then calls `audio.pause()` and `audio.seek(0)`. Setting the status first means the `"paused"` event that follows changes nothing, so listeners hear about the stop once. |
| `seekToWord(i)` | Does nothing when the status is `"empty"` or `"loading"`, or if `timeline.words[i]` doesn't exist. Otherwise it calls `audio.seek(words[i].start)` and sets `currentWord = wordAt(timeline, words[i].start)` and `currentSentence` immediately, even while paused. Unless playing, the status becomes `"paused"` in the same snapshot: `"stopped"` means at the beginning, and leaving `"ended"` makes a later `play()` continue from the seek. |
| `previousSentence()` | Does nothing when the status is `"empty"` or `"loading"`. Otherwise `seekToWord(previousSentence(timeline, audio.currentTime()))`. |
| `nextSentence()` | Does nothing when the status is `"empty"` or `"loading"`. Otherwise `n = nextSentence(timeline, audio.currentTime())`, and if `n` isn't null, `seekToWord(n)`. |
| `setSpeed(r)` | Throws `RangeError` unless `r` is finite and greater than 0. Otherwise it calls `audio.setRate(r)` and sets `speed = r`. |
| `load(t, src)` | Takes a new load id and drops any pending resume point. Sets `status = "loading"`, `timeline = t`, `currentWord = currentSentence = -1` and `error = null`. Then it awaits `audio.load(src)`; the port stops any current audio itself. If a newer load or replace has started by the time this one settles, it does nothing more. On success it calls `audio.setRate(speed)` and sets `status = "stopped"`; if a listener starts a newer load during that notification, this load counts as superseded. On failure it sets `status = "empty"`, `timeline = null` and `error` to the failure's message. The returned promise always resolves. |
| `replace(t, src)` | It is exactly `load` when the status is `"empty"`, or `"loading"` with no pending resume point (an ordinary `load` is still in progress). Otherwise it records a resume point, loads like `load`, and then, if still the newest, goes back to the resume point. Details below. |
| `dispose()` | Takes a new load id, so pending loads are ignored. Unsubscribes from the port, calls `audio.pause()`, and drops all listeners. Commands after `dispose()` do nothing. |

### `replace`: the resume point

1. **If a resume point is already pending** (an earlier `replace` is still loading), keep it. Otherwise record a new one:
   - `playing`: whether the status is `"playing"`
   - `offset`: the `spoken.start` of the last word at or before `wordAt(timeline, audio.currentTime())` that has a spoken range, or `null` if there is none
2. Load exactly as `load(t, src)` does.
3. If this replace is still the newest and loaded successfully:
   - If `offset` isn't null: `i = wordAtSpokenOffset(t, offset)`, and if `i >= 0`, `seekToWord(i)`.
   - Then, if `playing`, `play()`, even when there was no word to return to. Switching voices before the first word keeps playing from the start.
4. Clear the pending resume point once the newest load settles, whether it succeeded or failed.

### Notifications

- Each change builds a new frozen snapshot.
- Listeners are called only when at least one field differs from the previous snapshot. `timeline` is compared by identity.
- A listener that subscribes is not called with the current state; it reads `getState()` itself.
- A listener unsubscribed (or removed by `dispose`) during a notification is not called for it.
- Listeners receive the live state, so if one changes the Reader, every listener's last call still sees the latest snapshot.
- **Listeners must not throw.** An exception propagates to whatever caused the change; a throwing listener is a bug in the UI.
- **Initial state:** `status "empty"`, `timeline null`, `currentWord -1`, `currentSentence -1`, `speed 1`, `error null`.

## Browser adapter (experiment)

`createHtmlAudio(el: HTMLAudioElement): AudioPort` in `experiments/day3-timing/web/src/htmlAudio.ts`:

- **`load(src)`:**
  - Pauses the element, removes the previous load's listeners, and settles that load's promise by rejecting it with an `AbortError`. The Reader ignores stale loads by id anyway.
  - Sets `el.src`, resolves on `loadedmetadata`, and rejects on the element's `error` with `Could not load audio: <src>`.
- **`play()`:** returns `el.play()`, turning an `AbortError` rejection into a quiet resolve.
- **Events:**
  - `"playing"` comes from the element's `play` event.
  - `"paused"` comes from `pause`. Chrome also fires `pause` just before `ended`; the Reader's `ended` handling makes that harmless.
  - `"ended"` comes from `ended`.
  - `"error"` comes from the element's `error` after load has resolved.
- **`tick`:** a `requestAnimationFrame` loop that starts on `play` and stops on `pause` and `ended`. It is also stopped directly inside `load()` and `pause()`, because setting `src` drops the `pause` event that `el.pause()` queued.
- **`setRate(r)`:** sets `defaultPlaybackRate` and `playbackRate`.
- **`seek` and `currentTime`:** map to `el.currentTime`.

The adapter moves to `interfaces/browser/` in sub-project 4. There are no unit tests for it; it is checked by the page build and by listening.

## Page changes (experiment)

- `main.ts` creates one Reader around `createHtmlAudio(audio)`.
- **Changing the sample:** `reader.stop()` at once, so the old sample goes quiet. Then fetch, `buildTimeline`, render the source text, and `reader.load(timeline, url)`.
- **Changing the voice:** the same fetches, then render and `reader.replace(timeline, url)`, but only when the Reader holds this same sample (`openedSample`). After a failed or still-pending sample change it calls `load` instead, so another sample's place is never applied.
- **Controls:**
  - Play/Pause, Space, ⏮/⏭ and ←/→, and Stop call `play`/`pause`, `previousSentence`/`nextSentence` and `stop`.
  - Clicking a word calls `seekToWord(i)`, then `play()` unless the status is `"playing"`.
  - The speed select calls `setSpeed`.
- **One `subscribe` handler:**
  - moves the highlight when `currentWord` changes
  - sets the Play/Pause label from `status`
  - shows `error` when it changes
- **A sample with no generated voice, or a failed fetch or `buildTimeline`** (for the newest choice): the page calls `reader.stop()`, forgets `openedSample`, clears the text and shows the error.
- **What the page keeps:**
  - Fetching sample JSON, the speakable JSON and the voice manifest.
  - Its own load-id guard for the *fetches*. A slow fetch must not call `load` or `replace` after a newer selection.
  - The voice dropdown, rendering the source text with one span per source range, the unmapped list, and the spoken-text toggle.
  - The `buildTimeline` error message with the generate-all.sh hint.
- **What the page drops:**
  - `pendingResume`, `currentResume`, `tick` and `frame`.
  - Direct `audio.*` calls, other than creating the adapter.
  - The `play` wrapper with its `AbortError` filter.
  - The audio element listeners.

UI and behavior stay the same as today.

## Testing

**`reader/reader.test.ts`** uses `fakeAudio`. The fake has:
- a manual clock: `advance(seconds)` moves time and fires `"tick"` while playing
- loads that resolve or reject on demand
- a `play()` that can be set to reject
- a log of every call
- `emit()` keeps its playing flag in step with the event it fires
- `end()` fires `"paused"` then `"ended"`, in Chrome's order
- pending loads of the same source settle oldest first

It covers:
- **Each command row and each audio-event row** of the Behavior tables.
- **Ticks:** updating `currentWord` and `currentSentence`, with listeners called only when the word changes. Several ticks on the same word cause no notification. Ticks are ignored unless playing.
- **`stop`:** stays `"stopped"` when the `"paused"` event arrives afterwards.
- **`ended`:** `ended` and then `play()` rewinds to 0.
- **Out-of-order loads:** the older load resolving last is ignored.
- **Load failure:** the status becomes `"empty"` and `error` is set.
- **`play` rejection:** `error` is set and the status is unchanged.
- **`setSpeed`:** rejects 0, negative numbers and `NaN`. The speed is re-applied after each load.
- **`replace`:**
  - keeps the place, both playing and paused
  - before the first word, starts from 0
  - two quick replaces return to the *original* place
  - on an empty Reader, behaves like `load`
  - when the new timeline can't place the offset, stays at 0
- **`dispose`:** pending loads are ignored, listeners stop, and commands do nothing.
- **Snapshots** are frozen.

**Other tests:**
- **`sentenceAt`:** unit tests in `timing/timeline.test.ts`, including -1 for word -1 and for an empty timeline.
- **The `words.ts` refactor:** no new tests. The existing ones must pass unchanged.

## Verification (before calling it done)

1. `npm test` and `npm run typecheck` pass from the root. Core's no-DOM source typecheck covers `reader/`.
2. The page builds through Vite's API (with `publicDir: false`), and the bundle contains the Reader.
3. **The user listens in Chrome.** The same checklist as sub-project 1, all behaving exactly as before:
   - sync on `long`, `code`, `readme` and `complex`
   - click a word to jump and play
   - ⏮/⏭ and ←/→, with ⏮ restarting after 1s
   - Space
   - switching voices mid-sentence keeps the place and play/pause, including two quick switches
   - speed
   - Stop
   - letting a sample play to the end, then pressing Play to start again

## Out of scope

- Segmented or streamed audio, and live speech generation (sub-project 3).
- The desktop app, and moving the adapter to `interfaces/browser/` (sub-project 4).
- Volume, looping, auto-advance to another document, persisting the reading position, and a progress bar.
- Changes to speakable text, word mapping or sentence rules.
