# Day 3 Timing Experiment: Findings

Date: 2026-10-08
Kokoro: 0.9.4 (misaki 0.9.4, torch 2.14.1), voice `af_heart`, American English
Browser: Chrome
Audio output device: not recorded

## 1. Do Kokoro native timings work?

**Yes.** Every spoken word in every sample came back with a start and end time. No sample needed an aligner.

| Sample | Words | Audio | Kokoro chunks | Unmapped |
| --- | --- | --- | --- | --- |
| hello | 4 | 2.30s | 1 | 0 |
| messy | 33 | 14.80s | 1 | 0 |
| long | 226 | 74.20s | 4 | 0 |
| code | 93 | 60.55s | 7 | 0 |

## 2. Sync quality (by eye, Chrome)

| Sample | 0.75× | 1× | 1.5× | Notes |
| --- | --- | --- | --- | --- |
| hello | ✅ | ✅ | ✅ | |
| messy | | ✅ | | numbers, abbreviations, quotes all in sync |
| long | | ✅ | | last paragraph as in sync as the first |
| code | | ✅ | | long single words (URL, file path) start and end in sync |

**Chunk joins:**
- Times stay continuous across Kokoro chunks.
- In each chunk, the audio length exactly equals the length implied by its timestamps (zero-sample difference, checked in review).
- The only pauses at chunk boundaries are about 0.55s of natural silence.

## 3. Token text: written or spoken form?

**Written form.** Kokoro (through misaki and spaCy) reports each token as it appears in the source, and only normalizes the pronunciation:

- **Prose:** `Dr.`, `5` (from `$5`), `3.14`, `2026`, `10:30`, `a.m.`, `Jan.`, `5th` and `e.g.` all keep their written form.
- **Contractions:** `Don't` and `it's` are single tokens, not `Do` + `n't`.
- **Code-like strings stay one token:**
  - `getUserById`, `user_id`, `--save-dev`, `src/utils/fetch-user.ts`, `dev@voisynk.io`, `v2.3.1-beta`, `Ctrl+Shift+P`
  - the whole URL `https://github.com/voisynk/core/blob/main/README.md`
- **Whitespace defines tokens,** so pieces of code get glued together: `items.reduce((sum` and `applyDiscount(total` are each one token.

This is why mapping back to the source is nearly trivial: 356/356 words map onto the correct source text.

## 4. Unmapped words

None in any sample.

Some words highlight with their trailing punctuation trimmed. This is expected from `normalize`:
- `Dr.` → `Dr`, `e.g.` → `e.g`, `a.m.` → `a.m`, `Jan.` → `Jan`
- `95%` → `95`
- `>Reload` → `Reload`
- `--save-dev` → `save-dev`

Tokens with no letter or digit are dropped by `generate.py`, so they never get a highlight: `$`, `—`, quotes, `{ }`, `=>`, `+`, `>=`, `*`, `<`. While they are spoken, the previous word stays highlighted.

## 5. Pronunciation of technical text (main open problem)

These are pronunciation problems, not timing problems. The words that are spoken stay in sync with the highlight.

- **`=>` is under-read:** only "equals" is spoken; the `>` is skipped.
- **`users.json` sounds wrong:** the dot is treated as a full stop (a pause) instead of being read as "users dot json".
- **The URL loses its dots:** they are not spoken.
- **The URL is one 8.3-second word.** It stays in sync, but a single highlight sitting on the whole URL doesn't help the listener follow along.

**What this means for the Core:** technical text must be rewritten into speakable text before it reaches any speech engine. For example, `users.json` becomes "users dot json". Once the engine speaks words that aren't in the source ("dot"), `mapWords` can no longer find them in the source text. So the Core's Text Processing should produce speakable segments that each carry their source range. Timed words then map onto the speakable text (trivial, since the Core wrote it) and go back to the source through that segment table. This needs its own design.

## 6. Verdict

- **Native timings good enough for the MVP:** **yes**, for plain prose and for prose containing code, at 0.75×, 1× and 1.5×, including multi-chunk text.
- **Separate aligner needed:** **no**, not for Kokoro. Keep the Timing Independence boundary for future engines that lack native timing.
- **Mapping changes needed in the Core:** `mapWords` and `wordAt` are worth carrying forward. Before `mapWords` moves into the Core:
  - limit its search to the window (today `indexOf` scans to the end of the text)
  - cap how far the window can grow
  - add a test that ranges always increase and never overlap

## 7. Known limitations

- **Spoken-form engines:** an engine that reports spoken forms ("Doctor", "five") would break substring matching. After several misses, the widening window could also match a common word far ahead.
- **Lowercasing that changes length:** characters like `İ` change length when lowercased, which would shift ranges. No sample contains one.
- **Timing granularity:** times come from Kokoro's predicted durations, not from aligning against the actual audio. They sit on a grid of roughly 12.5–25ms, and adjacent words share boundaries.
- **Highlight fade:** the highlight fades in over 60ms, which adds a slight visual lag.
- **Audio output delay:** the audio device wasn't recorded. Bluetooth output would make the highlight look early.
- **Only Chrome was tested.**
- **macOS setup friction:**
  - the espeak-ng library bundled with `espeakng-loader` needed a data-path workaround (`fix_espeak_data_path` in `generate.py`)
  - `transformers>=4.40` had to be pinned
  - the first run downloads about 300MB
  - the workaround leaves a temp directory behind on each run
- **Partial timestamp loss would go unnoticed:** `generate.py` fails loudly only if *no* word has a timestamp; losing some words would not be reported. It didn't happen in any sample.

## 7a. Speakable text (technical words)

Spec: `docs/superpowers/specs/2026-10-08-speakable-text-design.md`.

Pipeline:
```bash
cd web && npm run speakable -- ../inputs/<name>.txt
cd ../speech && uv run generate.py ../out/speakable/<name>.txt
```

Technical words are rewritten into speakable pieces, each mapped to exact source characters, so Kokoro says "users dot json" while `users.json` stays highlighted on screen.

| Sample | Kokoro words | Unmapped | No source | Pieces |
| --- | --- | --- | --- | --- |
| code | 163 | 0 | 0 | 69 |
| complex | 273 | 0 | 0 | 112 |

**Listening check (user, Chrome, `complex` sample):**
- **Sync:** fine throughout, including the long URLs and paths. The highlight walks through them piece by piece instead of freezing on one 8-second word.
- **Sounds right:**
  - URLs, paths, dotfiles (`.env`, `~/.zshrc`), constants (`NODE_ENV`, `OPENAI_API_KEY`)
  - versions (`v2.4.0-rc.1`), IPs with ports, operators (`>=`, `&&`, `` `maxRetries` = `3` ``), `Cmd+Q`, emails
  - `macOS` → "mac O S"
  - `=` glued in `NODE_ENV=development` is spoken as "equals" by Kokoro itself
- **Prose traps left as written, as intended:** `Dr. McDonald`, `Ph.D.`, `D.C.`, `She/he/they`, `e.g.`, `a.m.`, the `*` bullets and the `>` quote line.
- **`@usman` and `#dev`:** Kokoro reads them as "at usman" and "dev". Acceptable.
- **Fixed after listening:** a unary `!` was silently dropped, so `!isLooping` sounded like "is looping" and the meaning flipped. A new `not` detector now speaks it as "not is looping".

**Still wrong or deferred** (found in code review; none is in the samples):
- `--port=3000` gets a stray space ("dash dash port =3000").
- `.NET` → "dot N E T".
- A single anchored segment in prose (`$5 /month`) is read as a path.
- `localhost:3000` drops the colon.
- `50 % rise` → "mod".
- Word starts are ASCII-only (`naïve_func`).
- Very long runs like `a.a.a.…` are slow (quadratic).
- If a sample's audio data is missing, the page shows a cryptic syntax error instead of "run generate.py first".

**What this proves:** a speakable-text layer with piece-level source mapping works with Kokoro end to end. Pronunciation fixes live entirely in the Core's text processing, and timing and highlighting don't need to change.

## 7b. Code blocks

Spec: `docs/superpowers/specs/2026-10-10-speakable-code-blocks-design.md`. Sample: `blocks`, with four fenced blocks (TypeScript, shell, a 12-line Python block, and one with no language).

| Sample | Kokoro words | Unmapped | No source |
| --- | --- | --- | --- |
| blocks | 131 | 0 | 0 |

How blocks are spoken:
- **Short blocks** (8 non-blank lines or fewer, and 600 non-whitespace characters or fewer) are announced ("TypeScript code."), read line by line, and closed ("End of code."). The fence lines highlight during the announcement and the closing.
- **Longer or wider blocks** are summarized ("Python code block, 12 lines, skipped."), and the whole block highlights.
- **Comments** are read as "comment: …". The colon was added after listening, because without it "comment" ran straight into the comment text. Measured, the colon gives about 0.26 s more pause.
- **Comment markers depend on the language:**
  - Python and shell use `#`
  - C-like languages use `//`
  - CSS, HTML and JSON have none
  - unknown languages use both

  So Python's `a // b` stays division.

Listening check (user, Chrome): fine for now. The comment pause could be lengthened later ("Comment. …").

**Known gaps** (from code review; none are in the samples):
- ~~**Performance:** `toSpeakable` grew faster than linearly on long documents (20,000 lines took more than 100 s).~~ **Fixed in `235491d`.** `SpeakableBuilder` now checks the last appended character instead of the whole growing string. 20,000 lines take 0.1–0.3 s, and a 400 KB Markdown document about 0.8 s, mostly parsing.
- **CSS, HTML and JSON blocks:** a stray `//` stays as written, and after 3 or more punctuation-only tokens one following word can lose its highlight.
- **PHP:** `#` comments aren't recognized, because `php` uses `//` only.
- **Unusual fence tags** are spoken awkwardly: `{r, echo=FALSE}`, `js{1,3}`, `python3`, `language-js`.
- **False comment markers:** a `//` or `# ` inside a string literal or mid-URL (`https://x.com/a//b`) is taken as a comment. This is a known limitation from the spec.
- **Detector side effects inside code:** SQL `SELECT *` → "times", shell `a > b` → "greater than", and `</a>` → "<slash a>". SQL `--` and block comments (`/* */`, `<!-- -->`) aren't recognized as comments.
- **Unclosed fences** stay prose as designed, but their backticks are left as written (an unclosed ```` ```js ```` is read as "```J S").

## 7c. Markdown

Spec: `docs/superpowers/specs/2026-10-10-speakable-markdown-design.md`. Sample: `readme` (`inputs/readme.md`). Markdown mode is chosen from the file extension; `.txt` sources are unchanged.

| Sample | Kokoro words | Unmapped | No source |
| --- | --- | --- | --- |
| readme | 141 | 0 | 0 |

**How it works:**
- The page shows the raw Markdown.
- A CommonMark + GitHub-flavoured parser (mdast) gives exact source positions, and the walk turns them into speech:
  - **Syntax is silent:** `**`, `_`, `~~`, backticks, link URLs and titles, list markers, `>` and HTML tags.
  - **Structure is announced** with a colon pause: "Heading:", "Quote:", "Image:", "Done:"/"To do:", GitHub alerts ("Note:", "Warning:" …), and spoken list numbers.
  - **Tables are summarized** ("Table, 3 rows, skipped.") until the tables sub-project.
  - **Code blocks** reuse the code-block rules, including inside quotes and list items.

**Listening check (user, Chrome):** everything sounded right, with two follow-ups:
- `\*care\*` was read with "asterisk". Escaped emphasis and code markers (`*`, `_`, `~`, backtick) are now silent, so it's spoken "care". Other escaped characters are still read (`\#1` → "#1").
- **Link definitions** (`[install]: https://…`) are silent **by design**. They're invisible when rendered, and the link text is read where the link is used ("the installation guide").

**Known gaps:**
- **Setext headings** (text with a `---` or `===` underline) are spoken as one piece, so there's no word-level highlight inside them.
- **Indented code blocks** have no "End of code.".
- **Entity inside a word:** `caf&eacute;` is spoken "caf é", and `&nbsp;` joins the words on either side.
- Whitespace inside silent syntax is kept (extra spaces, and trailing whitespace that the page trims). Kokoro ignores it.
- **Not handled:** reading tables (next sub-project), footnotes (definitions are read as plain paragraphs), and rendered Markdown on the page.

## 7d. Seeking

Spec: `docs/superpowers/specs/2026-10-11-seeking-design.md`.

**How it works:**
- **Click a word:** jumps there, and starts playing if paused.
- **⏮ / ⏭** step by sentence. ⏮ restarts the current sentence when you're more than 1 s into it; a quick second press goes back one more.
- **Keys:** Space, ← and →.

**Where sentences come from:** the *speakable* text (what's spoken), split with `Intl.Segmenter` plus every line start. So headings, list items, code lines, "End of code." and block summaries are separate stops. Two guards stop splits after abbreviations ("Dr. Smith", in quotes too; case-sensitive, so "20 ms." still ends a sentence) and after line-leading list numbers ("1. Run it").

| Sample | Sentence stops |
| --- | --- |
| long | 12 |
| blocks | 21 |
| readme | 25 |

**User check (Chrome):** everything worked: clicking words, ⏮/⏭ on `long`, `blocks` and `readme`, restart-then-back, the keys, and the highlight after jumps while paused.

**Known gaps:**
- Abbreviations not on the list still split ("U.S. Embassy").
- Listed ones still merge real boundaries in rare cases ("in Dec. Then").
- After choosing from a dropdown, focus stays there, so Space and the arrows do nothing until you click elsewhere.
- No paragraph or section jumps, no ±N-second skips, no scrubber, and the playback position isn't remembered.

## 7e. Voices

Spec: `docs/superpowers/specs/2026-10-12-voices-design.md`.

**Setup:**
- Default voices: `speech/voices.txt` (6):
  - US: Heart, Bella and Nicole (female); Michael (male)
  - UK: Emma (female); George (male)
- Generate everything with `experiments/day3-timing/generate-all.sh` (about 24 minutes).
- Add one voice by hand with `uv run generate.py --voice <id> …`.

**How it works:**
- Audio is generated ahead of time per voice: `out/<sample>.<voice>.{wav,json}`, plus an `out/voices.json` manifest. There is no server.
- One Kokoro pipeline per language (`a` = US, `b` = UK).
- Switching voice continues from the **same word**. Every voice speaks the same speakable text, so the word's speakable position finds it in the new voice's timings.

**Results:**
- All 42 sample × voice combinations map with 0 unmapped words, including Kokoro's British-English mode.
- Word counts are identical across voices. Speaking rate differs; for example, George reads the README in 78 s against Heart's 69 s.

**User check (Chrome):** everything worked:
- readable voice names
- mid-sentence switching keeps the place and play state
- sync for every voice, the British ones included
- seeking after switching

**Known gaps:**
- No on-demand generation. A new voice or new text needs a generation run; a local speech server is the next step for live text.
- English voices only (`a*`, `b*`).
- The voice choice isn't remembered across reloads.
- `out/` holds about 150 MB of audio.

## 7f. Live speech

Spec: `docs/superpowers/specs/2026-10-15-speech-engine-design.md`.

**How it works:** the page no longer needs pre-generated audio. Samples and pasted text (Text or Markdown) go through Core's `prepareSpeech` to the local engine (`cd adapters/speech/kokoro && uv run server.py`), and Vite forwards `/api` to it. Results are cached on disk, so a repeat is instant.

The page calls `reader.unload()` before generating speech for a new text and after any failure, so old audio can never play behind an error or while new speech is generated.

**Results:**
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

**Dependency:** spaCy's `en_core_web_sm` is now a pinned dependency of the engine. Before, misaki pip-installed it on first use, which needed the network at run time.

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

**From listening (2026-10-18, engine on `--device cpu`; not fixed yet, by choice):**
- **The first piece sometimes took up to 43 s.** Cause: a request that arrives while the engine is still warming up waits for the whole warm-up, which holds the synthesis lock: model load, US and UK pronunciation setup, and a sentence in each. A 26-character piece sent right after a start took 14.1 s instead of 0.5 s (warm-up 13.9 s with files already in memory); a cold start on the CPU is far longer (80 s on this worktree's first start). The page only says "Generating speech…". Options: warm up step by step, letting a real request go between steps (it then waits only for the model and its own language), and show "Starting the speech engine…" while the engine warms up; or rely on the desktop app starting the engine early.
- **Clicking a word ahead buffers for a few seconds.** Cause: the engine makes one piece at a time and can't abandon one it has started, so a click waits for the rest of the piece in flight, then the clicked sentence. On the CPU, full-size pieces (about 380 characters) took 3–6 s each. Option: cap pieces at about 250 characters (worst wait about 3 s on the CPU), at the cost of more joins.
- **Long sentences are split mid-way.** Cause: a sentence longer than the piece's size limit (100 characters at the start of a run, after a click, a voice switch or a heading) is cut at its last comma, else its last space. Examples: "…for the Hacktoberfest Open-Source AI" | "Challenge…" (at a space); "Like most Spring Getting Started guides," | "you can start … steps that are" | "already familiar to you." (one sentence cut twice). Options: keep sentences whole up to 400 characters, cutting inside only longer ones (a long first sentence then delays first audio, about 2.5–3 s on the CPU for 200 characters); or cut at commas only, never at a plain space below 400.

## 7h. Desktop app prototype

Spec: `docs/superpowers/specs/2026-10-18-desktop-app-design.md` (updated with these). Found by using the macOS app from 2026-10-19 to 2026-10-23.

**Fixed in the prototype:**
- **A memory leak made readings slow after a pause.** The engine reached 14 GB in a day, almost all of it swapped out, so the first request after a pause took 4–16 s. Cause: PyTorch kept each request's Apple GPU buffers for reuse, and every text has its own length, so they were almost never reused (about +45 MB a request). Emptying the MPS cache after each synthesis keeps the engine at about 2 GB.
- **An idle engine is paged out anyway.** Even at 2 GB, macOS paged the engine out within minutes on a Mac under memory pressure: 3.6 s and 1.3 s for the first request after 12 and 20 idle minutes. A keep-warm (one short word after each 3 idle minutes) brings that to 0.8 s and 0.6 s.
- **Bullets broke highlighting.** Kokoro dropped word timings for a piece when it was given "•", "◦" or "*" to say, and the engine failed the request. Core now silences line-start bullets and turns inline bullets into a pause; the engine returns audio without timings as `words: []` instead of failing.
- **"constructor" was read as "function Object() { [native code] }".** Core's lookup tables inherited JavaScript's built-in properties. Present since sub-project 1.
- **Selected text ran paragraphs together** ("perception.The three steps", read as "perception dot The") in apps whose Accessibility text drops the line breaks. The helper now takes the text from the app's own copy.
- **OCR kept wrapped lines apart,** which Core reads as separate sentences. Lines of a paragraph are now joined, with list items kept on their own lines.

**Tried and dropped:** a breathing glow on the text while speech was on its way. Most waits are 1–1.5 s, one breath, so it looked like a flash of yellow; on text without sentence ends it covered most of the panel. The ring around play stays. (WebKit doesn't repaint a CSS Custom Highlight for a CSS-animated variable, only for one a script sets.)

**Open, for reading quality (D):**
- **A new reading waits behind the old one's piece in flight.** The engine finishes the previous reading's current piece first: up to about 4 s on the CPU (already a §7g gap; seen often in the panel).
- **Text copied from Chrome can start with "￼"** (U+FFFC, where images or icons sit). It should be dropped from the speakable text.
- **Squares inside a line and "·"** (`▪■□` between words, "Home · About") are still spoken; no sign yet that Kokoro loses timings on them, as it did on "•".

**Found by reviewing the implementation (2026-10-24), fixed on the branch:** the reviews ran each task's code against its edge cases, and fixed among others:
- the app could freeze for good (the engine's status was announced while its lock was held, and the tray's update waits for the main thread), and two restarts at once could leave an extra 2 GB engine running
- the engine's 5 s kill reached only `uv`, orphaning the Python engine (it now runs in its own process group)
- pressing ⌥Space twice quickly could lose the user's clipboard (overlapping helper runs); one pick at a time now
- after an engine restart (a new port), the open reading broke with "start it with uv run server.py" advice; it now carries on in place
- the experiment page could no longer synthesize: browsers send `Origin` on every POST, and the Vite proxy passed it on (the proxy now drops it)
- "constructor" as a code fence's language was still read as code (a missed table); a dash after inline Markdown was silenced
- a slow app's late ⌘C copy could overwrite the clipboard after the restore (the helper waits up to 1.5 s when a selection is reported)

**Known gaps from the reviews, kept for later:**
- **Packaging (B):** no Content Security Policy yet (`csp: null`), every window has the same permissions, and the file dialog runs in the page, not in Rust. The app shows text only as plain text, never as HTML, which limits the risk meanwhile.
- **⌘C is posted by key position:** on Dvorak or Colemak, the helper sends another shortcut, and falls back to the Accessibility text.
- **VS Code and JetBrains copy the whole line** when nothing is selected, so "Nothing selected" doesn't show there. Skipping the copy when Accessibility reports an empty selection needs testing app by app first.
- **When Accessibility fails outright** (common in Chromium and Electron apps), the copy waits only 0.5 s; a copy that lands later isn't restored.
- **Restoring the clipboard counts as a change,** so a password manager's timed clear may not happen, and clipboard-history apps record the copied text.
- **Text in two columns,** picked together, is read line across line.
- **The picker doesn't cancel when another app takes focus** (Esc then can't reach it; a click anywhere on it, or ⌥⇧Space, does). Whether macOS takes focus from it as it appears needs a live test first.
- **Recording a shortcut:** the current global shortcuts stay live (pressing one runs it); a shortcut that fails to register at start-up shows only in the terminal; two saves within one round trip can still undo each other.
- **After an engine restart,** every window holding a reading speaks it again at once, the hidden panel included.

## 8. Changes to TECHNICAL_DECISION.md

- **§4 (TTS engine decision):** choose **Kokoro** as the first engine. It provides native word timings, so the MVP doesn't need an aligner.
- **§7 (Alignment engine):** keep the boundary, but defer building any aligner.
- **New, under Text Processing:** a **speakable-text layer** with source-range mapping is required for technical text (code, file names, URLs, symbols). Built and validated in §7a. It should move into `core/text/` with the next Core work.
  - **Done (2026-10-13):** the speakable layer and sentences now live in `core/src/text/`, and word mapping, lookup and seeking in `core/src/timing/`, as the `@voisynk/core` package. The page uses Core's `buildTimeline` facade. The speakable output for all 7 inputs is byte-identical, and the word ranges for all 42 sample × voice files are identical.
- **§10–§12 (reading state, playback controls, events):** built as Core's Reader (`core/src/reader/`, 2026-10-14). The page drives all playback through it, via an `<audio>` adapter (`web/src/htmlAudio.ts`, now `interfaces/browser/src/htmlAudio.ts`). One change from §12: UIs observe **state snapshots** (`getState`/`subscribe`) instead of named events such as `wordChanged`. A word change is a new snapshot whose `currentWord` differs. Known gap: the Reader has no unload command, so after a sample fails to load, the previous audio stays loaded (stopped) behind the error. Play, Space and ←/→ then still play that hidden sample, and the page's error stays on screen. **Closed (2026-10-16):** the page now calls `reader.unload()` before each new text and after any failure (§7f).
- **Reading in pieces (2026-10-17):** Core cuts text into pieces and the Reader starts after the first one, so first audio takes about a second instead of 8–20 s. See TECHNICAL_DECISION.md §21.
- **Speech engine (2026-10-15):** Kokoro runs as a local Python HTTP engine behind Core's `SpeechEngine`, with lazy loading, a disk cache and an optional idle exit. See TECHNICAL_DECISION.md §20 for the numbers, and for the packaging decision (frozen Python sidecar or ONNX) that is still open.
