# Reading quality

> Status: Draft, for the user's review.
> Date: 2026-11-03
> Core sub-project 4d. Picks up FINDINGS §7g/§7h's open reading-quality items (`experiments/day3-timing/FINDINGS.md`) and the missing-piece item 4c left for it (TECHNICAL_DECISION §24).

## Goal

Five fixes to how a reading sounds and responds:

1. **Missing audio heals itself.** A reading whose audio was cleared from the cache (Clear, low disk, the 1-hour trim after a long pause) carries on after a short buffering, instead of stopping with an error.
2. **Faster to respond.** A new reading, or a click on a word ahead, waits less behind the piece the engine is making.
3. **Whole sentences.** A long sentence is no longer broken at a plain space in the middle.
4. **Cleaner text.** Chrome's "￼", and "·" or squares between words, aren't spoken.
5. **The engine is ready sooner** after launch.

## Decisions

| Decision | Choice |
| --- | --- |
| Where missing audio is healed | **In Core**: the reader asks the speech document to make the text again from the missing piece (approach 1). The engine can't (it removes the text with the audio), and keeping an open reading's pieces through Clear wouldn't cover low disk or the trim. |
| How much is made again | **The missing piece and every one after it**: one missing file most likely means the cache was cleared. Pieces already played are made again only when gone back to. |
| Piece size | **At most 250 characters** (was 400): a new reading or a click waits for the piece in flight, about 1.0 s instead of 1.7 s on the user's Mac (its GPU, from the engine log: 121–250 characters median 1.0 s, 251–400 median 1.7 s, worst 2.6 s). The first piece of a run stays at 100. |
| A sentence too long for its piece | **Cut at a comma (or ; : —) only**, never at a plain space below 400 characters; one with none is kept whole (the user chose this over always-whole and over today's rule). |
| Warm-up | **In steps, the user's voice's language first**; ready after the first step. |

## Layout

```
core/src/speech/pieces.ts            MAX_PIECE 250; the cutting rules for a long sentence
core/src/speech/document.ts          remake(offset): drop the pieces from there on and make them again
core/src/speech/types.ts             SpeechDocument.remake
core/src/reader/reader.ts            a piece whose audio fails to load is made again once, then played on
core/src/text/speakable/scan.ts      U+FFFC dropped; "·" and ▪ ■ □ between spaces read as a full stop
adapters/speech/kokoro/kokoro_engine.py   warm-up in steps; keep-warm with the given voice
adapters/speech/kokoro/server.py     --voice; warm-up steps each under the lock; audio addresses carry ?made=
apps/desktop/src-tauri/src/engine.rs the engine is started with the voice from Settings
```

## 1. Missing audio heals itself

- **The trigger:** the reader's audio for a piece fails to load (the audio element's error while loading or playing a piece).
- **What happens:**
  - The reader shows buffering, as when it reaches unmade text, and calls `document.remake(piece.start)`.
  - The document drops that piece and every made piece after it, and starts a new run at the piece's start with a first piece of at most FIRST_PIECE, so playing resumes quickly. The run makes the rest ahead of playing, as a reading always does. Pieces before it are kept.
  - When the remade piece is there, the reader loads it and plays on from the same word (the same speakable offset it was at), as it does after buffering today.
- **One retry per piece:** if a remade piece's audio fails to load too, the reader stops with the error, as now. A later, different piece that fails gets its own retry.
- **A document that has stopped making** ("failed" or "cancelled") isn't remade; the reader stops with the error, as now. A "done" document starts making again.
- **The remade file's address:** the engine's audio addresses carry when the file was made (`/api/audio/<key>.wav?made=<ms>`), kept in the cached answer, so a remade file never has the address of the one that went missing. The engine sends audio as immutable for a year, so a web view could otherwise keep either. The engine serves the file whatever the query.
- **Also for the browser extension:** it's all in Core and the engine.

## 2. Pieces

- **Sizes:** a run's first piece is at most 100 characters (FIRST_PIECE, unchanged); each next one may be twice the one before, now up to **250** (MAX_PIECE, was 400): 100 → 200 → 250.
- **Cutting:** a piece holds as many whole sentences as fit (at least one). A sentence longer than the piece's limit is cut:
  1. after the last clause end (`,` `;` `:` `—`, followed by a space) within the limit, as today;
  2. else after the first clause end past the limit, within 400 characters of the piece's start;
  3. else, when the sentence ends within 400 characters, at its end (kept whole);
  4. else at the last space within 400 characters (a sentence over 400 characters with no clause end; rare). Text with no space at all there is taken whole, as today.
- So a piece can be longer than its limit (rules 2 and 3), up to 400 characters: a long sentence without commas starts a little later (about 1–1.5 s on the user's Mac), the trade-off chosen.
- What's unchanged: a piece always has something to say (a stretch with nothing to say joins the next), a no-break space never breaks.

## 3. Cleaner text

In the speakable text (`scan.ts`):

- **U+FFFC** (object replacement: where an image or icon sat in text copied from Chrome) is dropped wherever it is, mapped to nothing.
- **"·" (U+00B7) and ▪ ■ □ in the middle of a line, with a blank before and after** ("Home · About", "News ▪ Sport") are read as a full stop, as the round inline bullets already are.
- **A "·" not between blanks** ("e·mail", units) is left as it is.
- At a line start, ▪ ■ □ are already silent (LINE_MARKER); unchanged.

## 4. The engine ready sooner

- **`--voice NAME`** (new): the voice the user reads in. The desktop app passes Settings' voice when it starts the engine. Without it (or a name not in voices.txt), the first voice in voices.txt.
- **Warm-up in steps**, each step under the synthesis lock on its own, so a request can go between steps:
  1. Load the model, set up the given voice's language, and speak a short sentence in it. Then log `warm-up done in …s` (the desktop app's ready line: `engine.rs is_ready`, unchanged). On the user's Mac about 7 s after the engine starts, instead of about 10.4 s.
  2. For each other language in voices.txt: set it up and speak a short sentence (`warmed language 'b' in …s`).
- **A reading during step 2** waits for the step in progress (about 2.5 s at most), not for the whole warm-up.
- **A voice in a language not warmed yet** sets its language up on its first request, as today.
- **Keep-warm** speaks with the given voice (was the first voice in voices.txt). A voice changed in Settings while the engine runs is used from the engine's next start.
- **Step 1 failing** logs `warm-up failed`, which still counts as ready (as today); step 2 is then skipped, and the first request loads what it needs.

## Error handling

| What | What happens |
| --- | --- |
| A piece's audio fails to load | Buffering; the document makes the text again from that piece; playing resumes at the same word. |
| The remade piece fails to load too | The reading stops with the error, as now. |
| The engine can't be reached while remaking | As any engine failure today: the error, and Restart. |
| The document had stopped making (failed, cancelled) | No remake; the reading stops with the error, as now. |
| A reading during warm-up step 2 | Waits for the step in progress (about 2.5 s at most). |
| Warm-up step 1 fails | `warm-up failed`, counted as ready; step 2 skipped. |
| `--voice` names an unknown voice | The first voice in voices.txt, with a warning in the log. |

## Testing

- **Core:**
  - The reader: a piece whose audio fails is remade and played on from the same word, with buffering meanwhile; a remade piece that fails too stops the reading with the error; a stopped document isn't remade.
  - The document: `remake` drops that piece and the ones after, keeps the ones before, makes the text again from there starting with a short piece, and restarts a "done" document.
  - Pieces: the 250 cap; a clause end past the limit; a sentence with no clause end kept whole; a space cut only beyond 400.
  - Text: U+FFFC dropped (offsets mapped back to the source); "·" and ▪ ■ □ between blanks read as a full stop; "e·mail" unchanged.
- **Engine (Python):** warm-up runs in steps with the lock released between them, and "warm-up done" comes after step 1; `--voice` picks the warm-up's first language and keep-warm's voice, and an unknown one falls back with a warning; audio addresses carry `?made=` and are served with or without it.
- **Desktop (Rust):** the engine command carries `--voice` from Settings.
- **On the Mac (the user):** Clear the cache in Settings while a long reading plays: it carries on after a short buffering. A new reading and a click ahead start sooner. A long sentence isn't broken mid-way. "Home · About" reads without the dot. The first reading right after launch starts sooner.

## Out of scope

- Cancelling a piece the engine has started (Kokoro can't stop part-way).
- 4e step 2c and following a scroll in a screen pick (both decided against, §26).
- The other §7h gaps (clipboard, shortcuts, two columns).
