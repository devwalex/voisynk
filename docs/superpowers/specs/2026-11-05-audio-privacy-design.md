# Audio names a web page can't work out

> Status: Draft, for the user's review.
> Date: 2026-11-05
> Closes the gap §24 left open: `/api/audio` answers requests that carry no `Origin`, so a web page that knows the engine's port could check with `<audio src>` whether a given text and voice were ever spoken.

## Goal

A web page can no longer check whether a text it already has was read aloud. Today a cached piece's file name is a hash of public things (the engine version, the voice, the text), so a page can work out the name of every piece of a text it has, point an `<audio>` at the engine, and see whether it loads. After this change the name also depends on a secret the page can't know, so there is no name to ask for.

Nothing else changes: the panel, the reader and the browser extension use the addresses the engine gives them.

## Decisions

| Decision | Choice |
| --- | --- |
| How names are made unguessable | **A secret in the name** (approach 1): a random secret, kept in the cache folder, is mixed into every name. Rejected: a token per engine start in the addresses (an open reading's addresses would break at every restart); checking `Sec-Fetch-Site` or `Referer` (Voisynk's own panel, `tauri://localhost`, is cross-site too). |
| How it's mixed in | **HMAC-SHA256** with the secret as the key, over what's hashed today (`<engine version>\0<voice>\0<text>`). Names stay 64 hex characters, so addresses and the cache's file rules don't change. |
| Where the secret lives | **`secret` in the cache folder** (`~/Library/Caches/voisynk/speech/secret`): the secret goes with the audio it names. If macOS empties Caches, both go, and a new secret is made. |
| Audio cached before the secret | **Cleared at the first start that makes the secret, all of it**, those in use too, so the old names don't sit on the disk until the size limit is reached. (Not kept as Clear keeps them: the trim deletes only over the size limit, so kept pieces would stay findable by their old names for weeks; an open reading makes a missing piece again, §27.) |

## Layout

```
adapters/speech/kokoro/cache_secret.py       new: load the cache's secret, making it once
adapters/speech/kokoro/server.py             SpeechService takes the secret; key() is an HMAC; open_cache() sets up the cache at start
adapters/speech/kokoro/test_cache_secret.py  new
adapters/speech/kokoro/test_server.py        names depend on the secret; open_cache clears old pieces once
adapters/speech/kokoro/test_speech_cache.py  Clear and trim leave the secret alone
apps/desktop/src-tauri/tauri.bundle.json     cache_secret.py bundled with the engine
```

## The secret

- **What it is:** 32 random bytes (`secrets.token_bytes`), kept as 64 hex characters in the file `secret`, readable and writable only by the user (mode 600).
- **Loading it** (`load_secret(folder)`, at the engine's start):
  - The file holds 64 hex characters: that's the secret.
  - There's no file: make one. Write it to a temporary file in the folder (`.secret-….tmp`, mode 600), then link it to `secret`, which fails if the file exists by then. Two engines starting at once (the development app and an installed Voisynk share the folder) so end up with one secret: the one that loses the race reads the winner's. The temporary file is then removed (one left by a crash is removed by the cache's cleanup of old `.tmp` files).
  - The file holds anything else (cut short, edited): delete it and make a new one as above, with a warning in the log, so two engines starting at once end up with one secret here too.
  - It can't be read or written (the folder is read-only, the disk is full): use a secret for this run only, with a warning: `cache: couldn't keep the secret for the cache's names (…): pieces are cached until the engine stops`. Pieces are still protected; they can't be found after a restart and go by the trim.
- **Said once when made:** `cache: new secret for the cache's names: earlier pieces can't be found any more, so they're cleared`.

## Names

- `SpeechService(cache, voices, synthesize, engine_version, secret)`; `key(text, voice)` is `HMAC-SHA256(secret, "<engine version>\0<voice>\0<text>")` in hex.
- Addresses keep their form (`/api/audio/<key>.wav?made=<ms>`), and `audio_file` keeps serving any 64-hex name it has, so the panel, the reader and the extension don't change.

## Starting the engine

`open_cache(folder)` replaces the start's cache setup in `main()`:

1. Make the cache (`SpeechCache(folder)`, which makes the folder).
2. Load the secret.
3. If this start made it: clear the cache, every piece, those in use too. A clear that fails is logged, and the engine starts anyway.
4. Trim, as today.

It returns the cache and the secret for the service.

## Clear cache, the trim and cleanup

Unchanged. They only touch `<64 hex>.json`, `<64 hex>.wav` and `.*.tmp`, so `secret` is never deleted by them.

## Error handling

| What | What happens |
| --- | --- |
| No secret yet (the first start after the update, or Caches emptied) | Made; the cache is cleared; one line in the log. |
| Two engines start at once with no secret | One makes it; the other reads it. Only the one that made it clears the cache. |
| `secret` isn't 64 hex characters | Replaced, with a warning; the cache is cleared. |
| `secret` can't be read, or can't be made | A secret for this run only, with a warning; the cache isn't cleared. |
| An engine from before this change shares the folder | It keeps its own names and its pieces stay findable by it only, until it's updated. |

## Testing

- **The secret (`test_cache_secret.py`):** a first load makes a mode-600 file of 64 hex characters and says it made it; a second load returns the same secret and says it didn't; another engine making the file between the write and the link means its secret is used and the temporary file is gone; a file that isn't 64 hex characters is replaced with a warning; a folder that can't be written gives a secret for the run with a warning, and no file.
- **Names (`test_server.py`):** two secrets give two names for the same text and voice; a name worked out the old way (plain SHA-256 of the same things) gets 404 from `/api/audio`, while the address the engine gave plays.
- **Starting (`test_server.py`):** `open_cache` on a folder with pieces and no secret clears them all, those in use too; with a secret already there it keeps them; a clear that fails is logged and the cache still opens.
- **Clear and trim (`test_speech_cache.py`):** both leave `secret` in place.
- **On the Mac (the user):** after the update, the engine log says the secret was made and the cache cleared, once; reading works; the same text read again after restarting the app comes "from the cache"; `ls -l ~/Library/Caches/voisynk/speech/secret` shows `-rw-------`.

## Out of scope

- Refusing audio requests by where they come from (`Sec-Fetch-Site`, `Referer`): decided against above.
- Who on the same Mac can reach the engine: any program the user runs can read the cache folder anyway.
- The uv download cache and the other items still open in §24.
