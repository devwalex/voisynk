# An engine update that doesn't need the internet at launch

> Status: Draft, for the user's review.
> Date: 2026-11-08
> Sub-project 3 of "item 1" (§23's "Still open": an engine update made offline leaves no speech). Sub-project 2, updates that install themselves, is §30.

## Goal

An update that changes the speech engine's packages or files gets them while it's downloaded, online, before the app is replaced. The new version then starts speaking without the internet. When it can't (a `.dmg` installed by hand while offline), it says it needs the internet once, and finishes by itself when the Mac is back online.

## Decisions

| Decision | Choice |
| --- | --- |
| When the new engine is set up | **During "Update and restart"**, after the download and before the app is replaced: the update is downloaded online anyway. |
| Where | **A second environment beside the one in use** (`engines/<id>/envs/<lock>`); the running engine is never touched, and the new version runs from the ready one. Rejected: only filling uv's download cache ahead (in `~/Library/Caches`, which cleaner apps empty); updating the environment in place before the restart (it changes files under an engine that's speaking). |
| If preparing fails | **Nothing is installed**: Settings says "Couldn't update to 0.2.0" with Retry, and the current version keeps working. |
| When a new version still can't set up offline | **It says it needs the internet once, and finishes by itself** once the Mac is online (a quiet check every 30 s). Rejected: keeping the previous version's engine running (every app change would have to keep working with older engines; §27 changed the engine's interface); "setup failed" with Retry, as today. |

## How it works

### During an update (`updates.rs`, new `prepare.rs`)

`install` today calls the plugin's `download_and_install`. It becomes:

1. **Download** with `Update::download`, which also checks the signature (the plugin verifies before returning the bytes, and `install` verifies again).
2. **Read the new version's engines** from the archive, in memory (`flate2` and `tar`, already built for the plugin, added as our own dependencies): `Voisynk.app/Contents/Resources/engines/catalog.json`, and for each engine that is installed here (has `installed.json`), its folder `engines/<source>/` (`pyproject.toml`, `uv.lock`, `.python-version`, the code).
3. **Compare** each engine's wanted record (the sha256 of the new `uv.lock` and of its new file list, as `Install::wanted` computes) with `installed.json`:
   - The same: nothing to prepare (most updates).
   - **The lock differs:** unpack that engine's folder into `engines/<id>/next/` and run setup's `uv sync` with it as the project, into `engines/<id>/envs/<first 16 hex of the lock's sha256>`, under the engine's `setup.lock`. On success, write `.ready` inside the environment. (The engine's `pyproject.toml` has no build system, so the project itself isn't installed there, and `next/` is removed after the sync.) A new `.python-version` is downloaded into the shared `python` folder as usual.
   - **The file list differs:** each file not already present with its sha256 is downloaded into `engines/<id>/downloads/<sha256>` (checked, resumed, as setup downloads them).
   - Settings and the menu show "Preparing the speech engine for 0.2.0…" (a new `UpdateState::Preparing { version }`; the menu still says "Update to 0.2.0…").
4. **If preparing fails** or is cancelled (quitting cancels it, as it cancels setup): `Failed { error: "Couldn't prepare the speech engine: …", version }`, with Retry. Nothing is installed; `next/` is removed.
5. **Install** the bytes (`Update::install`) and restart once no reading plays, as now.

### When the new version starts (`setup.rs`)

- **`installed.json` records the environment's folder** (`env`, a new field; a record without it means today's `engines/<id>/env`). The engine runs that folder's `bin/python`.
- **A new lock** sets up `envs/<lock>`: if it has `.ready`, uv isn't run at all; otherwise `uv sync` into it, then `.ready`. A record whose lock is unchanged keeps its folder, so today's `env` is never moved or installed again.
- **A missing file** is moved in from `downloads/<sha256>` when it's there and checks; otherwise downloaded, as today.
- **After recording the install:** every environment other than the recorded one (`env`, `envs/*`, `next/`) is set aside and removed, as Repair does it (renamed first, so Finder's `.DS_Store` can't stop it halfway); `downloads/` is emptied. An environment prepared for an update that was never installed goes the same way.
- **Repair** forgets every environment folder (`env` and `envs/*`) and installs the one it wants again, as today.

### Offline after all (`engine.rs`)

- A setup that failed because the Mac is offline (uv's offline signs, as `setup_failure` reads them, or a file download that couldn't connect) becomes a new status, **`WaitingForInternet { update }`**, not `InstallFailed`:
  - Settings: "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online." (For a first install: "…to set up the speech engine.") Retry stays.
  - The menu: "Waiting for the internet…".
- **While waiting**, every 30 s a thread tries a TCP connection (3 s timeout) to `pypi.org:443`. When it connects, setup runs again, showing its steps; if it fails offline again, it goes back to waiting. Nothing else changes on screen between tries.
- Any other failure (the disk is full, a package that won't install) stays `InstallFailed`, with Retry.

## Error handling

| What | What happens |
| --- | --- |
| The network drops while preparing | "Couldn't update to 0.2.0 · Couldn't prepare the speech engine: …" with Retry; the current version keeps working. Retry resumes: the half-done environment isn't `.ready`, so uv finishes it; file downloads resume from `.part`. |
| Quitting while preparing | Cancelled; nothing installed; the next Retry continues. |
| Repair while preparing | Repair waits about a second for `setup.lock`, then says a setup is finishing (as today). |
| The update has no engine changes | No preparing; installs as now. |
| The archive has no catalog or engine folder | "The update is incomplete." Nothing is installed. |
| A new version installed from a `.dmg` while offline | `WaitingForInternet`; finishes by itself online. |
| uv's cache was emptied after preparing | Nothing: the prepared environment doesn't need the cache. |
| The prepared environment was deleted by hand | As a `.dmg` installed offline. |
| A development build | No updates install (as §30), so nothing is prepared. |

## Testing

- **Rust:**
  - reading the catalog and an engine's folder from a `.tar.gz` (a small archive made in the test), and "incomplete" when they're missing;
  - what to prepare: nothing, the environment, the files, or both;
  - the environment's folder from a record, with and without `env` (today's records);
  - a `.ready` environment isn't synced again; one without `.ready` is;
  - a file is moved from `downloads/` only when its sha256 matches;
  - after recording, the other environments, `next/` and `downloads/` are removed, and the recorded one is kept;
  - an offline failure waits for the internet, and any other failure doesn't;
  - the new update state's menu label.
- **On the user's Mac, nothing published:** a test 0.1.0, and a test 0.1.1 whose `uv.lock` changes one small package:
  1. Update 0.1.0 to 0.1.1 online, while reading: "Preparing the speech engine for 0.1.1…", then the restart. With Wi-Fi off, quit and open Voisynk: it speaks.
  2. Reinstall 0.1.0, then install 0.1.1 by hand with Wi-Fi off: "needs the internet once". Turn Wi-Fi on: within about 30 s it sets up and speaks, with nothing pressed.
  3. Turn Wi-Fi off while 0.1.0 prepares 0.1.1: "Couldn't update to 0.1.1"; 0.1.0 keeps speaking. Turn it on and press Retry: it finishes.
  4. Only one environment folder is left in `~/Library/Application Support/Voisynk/engines/kokoro`.

## Out of scope

- uv's download cache in `~/Library/Caches` (its own item).
- Intel Macs, Windows and Linux.
- Keeping an older engine running with a newer app.
