# Speech cache limit

> Status: Approved design, implemented (plan: `docs/superpowers/plans/2026-10-28-cache.md`, which lists what changed while building it)
> Date: 2026-10-28
> Core sub-project 4c, the cache. Builds on the speech engine (`2026-10-15-speech-engine-design.md`), the app shell (`2026-10-18-desktop-app-design.md`) and packaging (`2026-10-25-packaging-design.md`).
> Next: **4d. reading quality** (the FINDINGS §7g and §7h listening findings), then **4e. highlighting in place on the original text**.

## Goal

The speech cache never takes much of the user's disk. Today the engine keeps every piece it makes, forever: `~/Library/Caches/voisynk/speech` grows with every new reading. On the developer's Mac it holds 473 pieces (206 MB, about 71 minutes of speech), on a disk with 18 GB free out of 460.

The cache is only there for speed: a piece read again plays at once instead of being made again. Losing any piece costs only the time to make it again, so the engine may delete pieces whenever it needs to.

## Decisions

| Decision | Choice |
| --- | --- |
| What the cache is for | **Speed only.** It is not a library of saved readings. Saving a reading to keep is a separate, later feature. |
| Format | **WAV, as today** (mono, 16-bit, 24 kHz: 48 KB per second of speech). The 4a spec listed compressed audio for this sub-project; a limit solves the disk problem without it. Compressing would cost a codec in the engine and a decoding step before every play, for a cache that is deleted freely anyway. |
| Limit | **A fixed 500 MB**, about 2.9 hours of speech, plus **"Clear cache"** in Settings. It isn't a setting. MB here are decimal (500,000,000 bytes), as Finder counts them. |
| What goes first | **The piece used longest ago.** |
| Low disk | **Under 5 GB free on the cache's disk, the cache shrinks to the pieces used in the last hour.** Speech still works: new pieces are made and kept until they're more than an hour old, then deleted. Once there's room again, it caches as normal. |
| A reading in progress | **Pieces used in the last hour are never deleted**, by the limit, by low disk or by Clear. The reader makes all of a text's pieces ahead, as fast as the engine can (a 20-minute article in 2–4 minutes), so a piece can wait a long time to be played. An hour covers readings up to about an hour long. |
| A piece deleted before it is played | **Left for 4d.** A reading longer than about an hour, or paused for more than an hour, followed by a Clear or low disk, loses its unplayed pieces. When the reader reaches one, the reading stops with "Could not load audio". Making the reader ask the engine again for a missing piece is the first item of 4d (reading quality). |
| Where the rules live | **In the engine**, the only program that writes the cache, so nothing races it. The browser interface gets the limit too, since it uses the same engine. |
| Scope | **The speech cache only.** The uv download cache (`~/Library/Caches/Voisynk/uv`) stays as it is: it changes only at setup and engine updates. |

## The engine

### `adapters/speech/kokoro/speech_cache.py`

A new module holds every cache rule. `server.py` keeps making speech and serving it, and calls into it. It lives in the Kokoro folder because the app bundles the engine's files from there (`tauri.bundle.json`). A second engine moves it to a shared place.

A `SpeechCache` is made with:
- the cache folder;
- `limit` (500,000,000 bytes), `min_free` (5,000,000,000 bytes) and `protect` (3,600 seconds);
- `now` and `free_bytes`, functions for the time and the free space on the folder's disk. They default to `time.time` and `shutil.disk_usage(folder).free`; tests pass fakes.

What it does:
- **An entry** is a pair, `<key>.json` and `<key>.wav`. Its size is both files together. A `.json` without its `.wav`, or a `.wav` without its `.json`, is a broken entry: it is never served or counted, and a trim deletes it once it is older than `protect` (until then, another engine sharing the folder may be writing its other half).
- **Last use** is the later of the `.json`'s and the `.wav`'s modified times (another engine re-making an entry swaps in its `.wav` first). `touch(key)` sets the `.json`'s to now. A time more than `protect` in the future counts as old.
- **`trim()`** scans the folder. It reads the disk rather than keeping a count, so two engines sharing the folder (a dev copy and the installed app) stay correct, and each one's one-hour protection covers the other's pieces. Then:
  - it deletes broken entries older than `protect`;
  - it deletes temporary files (`.*.tmp`, from `_temp`) more than an hour old, left by a crash;
  - its target is 0 bytes when `free_bytes()` is under `min_free`, else `limit`;
  - it deletes entries oldest first, skipping those used within `protect` (and, read again just before each delete, those used since the scan), until the cache is at or under the target, or only protected entries remain.
- **Deleting an entry** removes the `.json` first, then the `.wav`. Writing puts the `.json` last, so an entry cut off halfway through either one counts as missing and is made again.
- **`clear()`** deletes every entry not used within `protect`. It returns `{"cleared": bytes, "kept": bytes}`.
- **`stats()`** returns `{"bytes": ..., "pieces": ..., "limit": 500000000, "lowDisk": true|false}`. Broken entries and temporary files aren't counted.
- A file that disappears during a scan or a delete (another engine got there first) is skipped, not an error.

### Changes to `server.py`

- `SpeechService` takes a `SpeechCache`. `main()` makes one for the cache folder and calls `trim()` once at start.
- **Uses:**
  - `speak()` touches the entry before reading it from the cache, so an entry about to be returned is already protected;
  - a new entry is new, so it needs no touch;
  - `audio_file()` touches the entry for every audio request, each byte range included, so a piece being played stays protected.
- **Trimming:** `speak()` calls `trim()` after writing a new entry, still under the synthesis lock, so one trim runs at a time in each engine. The new entry has just been used, so it is protected.
- **Two new requests:**
  - `GET /api/cache` returns `stats()`;
  - `POST /api/cache/clear` returns `clear()`, under the synthesis lock so it can't run alongside a trim.

  Like `/api/speech`, the clear request must have `Content-Type: application/json`, with a body of `{}`. Browsers then preflight it, and the engine allows that only for `--allow-origin` origins, so a web page can't clear the cache. Both requests pass `admitted()` (host and origin), like every other request.
- The log gets one line per trim that deleted something ("cache: deleted 12 pieces · 4.8 MB · 499.2 MB kept"), and one line when low disk starts and ends.

## The app

### `interfaces/browser/src/httpEngine.ts`

Two calls beside the speech calls: `createHttpCache(base, options)`, with `.stats()` and `.clear()`, returning the JSON above. Errors are reported the same way as the speech calls' errors.

### Settings

A new row under "Speech engine":

> Speech cache: 206 MB of 500 MB  [Clear cache]

- **Reaching the engine:** Settings calls the engine's URL from the `ready` engine status, as the reading windows do. The CSP already allows `http://127.0.0.1:*`. No Rust changes.
- **When the size refreshes:** when Settings opens, when the engine becomes ready, and after a clear.
- **Sizes:** whole MB, rounded. Under 1 MB, it shows "less than 1 MB". With no pieces, it shows "Speech cache: empty".
- **After a clear:** "Cleared 203 MB", plus "· 2 MB from the last hour kept for readings in progress" when anything was kept. A failed clear shows its error in the row.
- **Low disk:** the row adds "Your Mac has less than 5 GB free, so the speech cache keeps only the last hour's speech."
- **While the engine isn't ready** (setup, starting, failed, stopped): "Available once the speech engine is running", with the button disabled.

The row's wording comes from a small pure function (`cacheSummary`) next to the Settings window, so it can be tested without a window.

## Error handling

- **A file the engine can't delete** (permissions, a disk error): it is logged once per trim and skipped. Trimming carries on with the next entry, and making speech never fails because of the cache.
- **`free_bytes()` failing:** it counts as not low on disk, and the failure is logged.
- **`stats()` or `clear()` failing:** the request answers 500 with the error, and Settings shows it in the row.
- **The engine stops during a clear:** Settings shows the request's error. Whatever was already deleted stays deleted, and the rest is deleted at the next clear or trim.

## Testing

- **`adapters/speech/kokoro/test_speech_cache.py`** (new), with a temporary folder, a fake clock and a fake free space:
  - the oldest entries go first, until the cache is at or under the limit;
  - entries used within the last hour survive the limit, low disk and clear;
  - low disk shrinks the cache to the protected entries, and a new entry made then is deleted once it is no longer protected;
  - `touch` moves an entry to the back of the queue;
  - broken entries (a `.json` or `.wav` alone) are deleted and never counted;
  - temporary files are deleted after an hour, not before;
  - `clear()` and `stats()` report the right numbers;
  - a file deleted by someone else mid-trim is skipped;
  - a file that can't be deleted is skipped, and trimming carries on.
- **`test_server.py`:**
  - `GET /api/cache` and `POST /api/cache/clear` answer as above;
  - an answer from the cache and an audio request each touch the entry;
  - a new entry triggers a trim;
  - clear refuses a body that isn't JSON (415) and a disallowed origin (403).
- **`interfaces/browser`:** `createHttpCache(base, options)` with `.stats()` and `.clear()`, on success and on an engine error.
- **`apps/desktop`:** `cacheSummary` for each case: sizes, empty, under 1 MB, after a clear with and without kept bytes, low disk, engine not ready, error.
- **`lib.rs`:** the existing test that the bundle matches `adapters/speech/kokoro` covers `speech_cache.py` once it is added to `tauri.bundle.json`.

## Verification (before calling it done)

On the developer's Mac, with a packaged build:
1. Settings shows about 206 MB of 500 MB.
2. Clear the cache during a reading: the reading carries on, and Settings says what was cleared and what was kept. (Within the first hour of a reading; a Clear later than that can stop it, until 4d.)
3. Read again: the size grows, and the engine log shows "made" rather than "from the cache" for pieces that were cleared.
4. The engine, run with the limit lowered to 200 KB as an uncommitted change (the limit has no option), and with each new piece backdated two hours (both its files), trims as pieces are made: the oldest pieces go, and the log says so. (The plan's Task 6 Step 2 does this.)

## Docs

A new section in TECHNICAL_DECISION, "24. Speech cache (2026-10-28)": the limit, the one-hour protection, low disk, and why WAV stays.

## Out of scope

- Compressed audio.
- A limit the user can change.
- The reader asking the engine again for a piece deleted before it is played (the first item of 4d).
- Limiting the installed engines.
- The uv download cache: 844 MB as Finder counts it. uv installs packages by cloning them from it, so the cache and the installed engine share space on disk, and its real cost is unknown. Measuring it means deleting it, which costs a full download at the next engine update or Repair.
- A cache shared between engines, or moving `speech_cache.py` to a shared folder (with the second engine).
