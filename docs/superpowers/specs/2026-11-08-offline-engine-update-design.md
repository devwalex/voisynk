# An engine update that doesn't need the internet at launch

> Status: Approved ("go on"), updated to the prototype.
> Date: 2026-11-08
> Sub-project 3 of "item 1" (§23's "Still open": an engine update made offline leaves no speech). Sub-project 2, updates that install themselves, is §30.

## Goal

An update that changes the speech engine's packages or files gets them while it's downloaded, online, before the app is replaced. The new version then starts speaking without the internet. When it can't (a `.dmg` installed by hand while offline), it says it needs the internet once, and finishes by itself when the Mac is back online.

## Decisions

| Decision | Choice |
| --- | --- |
| When the new engine is set up | **During "Update and restart"**, after the download and before the app is replaced: the update is downloaded online anyway. |
| Where | **A second environment beside the one in use** (`engines/<id>/envs/<lock>`); the running engine is never touched, and the new version runs from the ready one. Rejected: only filling uv's download cache ahead (in `~/Library/Caches`, which cleaner apps empty); updating the environment in place before the restart (it changes files under an engine that's speaking). |
| If preparing fails | **Because the internet is out of reach: nothing is installed**: Settings says "Couldn't update to 0.2.0" with Retry, and the current version keeps working. **For any other reason** (a catalog or `uv.lock` this version can't read, a package that won't install): logged, and the update installs; the new version sets its engine up itself when it starts, as before. Preparing is a head start, and it must never block updates for good. |
| When a new version still can't set up offline | **It says it needs the internet once, and finishes by itself** once the Mac is online (a quiet check every 30 s). Rejected: keeping the previous version's engine running (every app change would have to keep working with older engines; §27 changed the engine's interface); "setup failed" with Retry, as today. |

## How it works

### During an update (`updates.rs`, new `prepare.rs`)

`install` today calls the plugin's `download_and_install`. It becomes:

1. **Download** with `Update::download`, which also checks the signature (the plugin verifies before returning the bytes, and `install` verifies again).
2. **Read the new version's engines** from the archive, in memory (`flate2` and `tar`, already built for the plugin, added as our own dependencies): `Voisynk.app/Contents/Resources/engines/catalog.json`, and for each engine that is installed here (has `installed.json`), its folder `engines/<source>/` (`pyproject.toml`, `uv.lock`, `.python-version`, the code).
3. **Compare** each engine's wanted record (the sha256 of the new `uv.lock` and of its new file list, as `Install::wanted` computes) with `installed.json`:
   - The same: nothing to prepare (most updates).
   - **The lock differs:** unpack that engine's folder into `engines/<id>/update/` (under the engine's `setup.lock`, emptied first; removed at once when there's nothing to prepare, else by the new version's setup) and run setup's `uv sync` with it as the project, into `engines/<id>/envs/<first 16 hex of the lock's sha256>`, under the engine's `setup.lock`. On success, write `.voisynk-ready` (holding the lock's sha256) inside the environment. (The engine's `pyproject.toml` has no build system, so the project itself isn't installed there.) A new `.python-version` is downloaded into the shared `python` folder as usual. The environment in use is never written to: if it has the name `envs/<lock>` (an earlier update's, updated in place to another lock since, when the user went back a version), the new one goes into `envs/<lock>-2`. Nothing is installed when an environment in `envs/` is already ready for the lock.
   - Checked on the user's Mac: uv built a second environment from the installed app's cache in 8 s, offline, using about 0 MB more disk (macOS clones the cached files).
   - **The file list differs:** each file not already present with its sha256 is downloaded into `engines/<id>/downloads/<sha256>` (checked, resumed, as setup downloads them).
   - Settings and the menu show "Preparing the speech engine for 0.2.0…" (a new `UpdateState::Preparing { version }`; the menu still says "Update to 0.2.0…").
4. **If preparing can't reach the internet:** `Failed { error, version }` with setup's own message (such as "Couldn't download the speech engine's Python or packages: check your internet connection."), under "Couldn't update to 0.2.0", with Retry; nothing is installed. **Any other failure** is logged and the update installs. **Quitting** cancels it first thing (uv and curl are killed at once; an unfinished environment isn't marked ready) and waits up to 3 s. The unpacked code is removed in every case.
5. **Install** the bytes (`Update::install`) and restart once no reading plays, as now.

### When the new version starts (`setup.rs`)

- **`installed.json` records the environment's folder** (`env`, a new field; a record without it means today's `engines/<id>/env`). The engine runs that folder's `bin/python`.
- **A new lock:** if an environment in `envs/` is ready for it (`.voisynk-ready` holds its sha256, and its Python is there), uv isn't run at all and that folder becomes the one in use. Otherwise the environment in use is updated in place, as today (only what changed is installed), and marked ready for the new lock. A record whose lock is unchanged keeps its folder, so today's `env` is never moved or installed again.
- **A missing file** is moved in from `downloads/<sha256>` when it's there and checks; otherwise downloaded, as today.
- **After recording the install:** every environment other than the recorded one (`env`, `envs/*`) is set aside and removed, as Repair does it (renamed first, so Finder's `.DS_Store` can't stop it halfway); `downloads/` is emptied. An environment prepared for an update that was never installed goes the same way.
- **Repair** forgets every environment folder (`env` and `envs/*`) and installs the one it wants again, as today.

### Offline after all (`engine.rs`)

- A setup that failed because the Mac is offline (uv's offline signs, as `setup_failure` reads them, or a file download that couldn't connect) becomes a new status, **`WaitingForInternet { update }`**, not `InstallFailed`:
  - Settings, the panel and the Welcome window: "Voisynk needs the internet once to update the speech engine. It finishes by itself when you're online." (For a first install: "Voisynk needs the internet to set up the speech engine. …") Retry and the log stay.
  - The menu: "Waiting for the internet…".
- **While waiting**, every 30 s a thread tries TCP connections (3 s timeout) to `files.pythonhosted.org:443` (where uv downloads the locked packages) and to each host the catalog's files come from (today `huggingface.co:443`): a network that lets only one through would otherwise set up again every 30 s.
- **Offline, for uv:** no DNS, no connection, or one that stalled or dropped partway ("operation timed out", "network timeout", "connection reset", "connection closed", "end of file before message length reached": uv 0.11's own words, checked against a test server that stalls and one that hangs up), read across uv's wrapped lines. Not an HTTP error status (a 404), a certificate a network replaced, or a local timeout ("Bytecode timed out" on a slow Mac): waiting for the internet doesn't fix those. Reading a flaky connection as "not the internet" would install an update whose engine then can't be set up. When it connects, setup runs again, showing its steps; if it fails offline again, it goes back to waiting. Nothing else changes on screen between tries.
- Any other failure (the disk is full, a package that won't install) stays `InstallFailed`, with Retry.

## Error handling

| What | What happens |
| --- | --- |
| The network drops while preparing | "Couldn't update to 0.2.0 · Couldn't download the speech engine's Python or packages: check your internet connection." with Retry; the current version keeps working. Retry downloads the update again and resumes: the half-done environment isn't ready, so uv finishes it; file downloads resume from `.part`. |
| Quitting while preparing | Cancelled; nothing installed; the next Retry continues. |
| Repair while preparing | Repair waits about a second for `setup.lock`, then says a setup is finishing (as today). |
| The update has no engine changes | No preparing; installs as now. |
| The archive has no catalog, or no `uv.lock` for an engine set up here, or a catalog this version can't read | Logged ("The update is incomplete: …"); the update installs, and the new version sets up at its start. |
| A host the files come from stays out of reach (blocked on this network) | Each Retry says to check the internet connection; the version in use keeps working. Accepted: installing would leave the new version without speech. The `.dmg` is the way round. |
| A later version builds environments differently (new uv flags, extras) | Its catalog must say so (a new method) or its `.voisynk-ready` must change, or this version would prepare an environment the old way and mark it ready for the lock. Noted in `uv_sync`'s comment. |
| An older version runs after a newer one recorded `envs/<…>` | It ignores the field and starts `env`'s Python, which is gone: "Couldn't start… Repair installs it again", and Repair does (its Repair leaves `envs/` behind). Rare: only going back to a version from before this one. |
| A new version installed from a `.dmg` while offline | `WaitingForInternet`; finishes by itself online. |
| uv's cache was emptied after preparing | Nothing: the prepared environment doesn't need the cache. |
| The prepared environment was deleted by hand | As a `.dmg` installed offline (the environment in use is updated in place, online). |
| A development build | No updates install (as §30), so nothing is prepared. |

## Testing

- **Rust:**
  - reading the catalog and an engine's folder from a `.tar.gz` (a small archive made in the test), and "incomplete" when they're missing;
  - what to prepare: nothing, the environment, the files, or both;
  - the environment's folder from a record, with and without `env` (today's records);
  - a ready environment isn't synced again; a half-done one is finished by the next prepare and never used unfinished;
  - preparing never writes to the environment in use;
  - a file is moved from `downloads/` only when its sha256 matches;
  - after recording, the other environments and `downloads/` are removed, and the recorded one is kept;
  - an offline failure waits for the internet, and any other failure doesn't; whether a connection opens;
  - uv run for an update: its output in the log, its last lines in the message, stopped by a quit;
  - the new update state's menu label, and no check while preparing.
- **Desktop (Vitest):** the waiting line and its buttons; "Preparing the speech engine for 0.2.0…".
- **On the user's Mac, nothing published:** a test 0.1.0, and a test 0.1.1 whose `uv.lock` adds one small package. uv installs from its cache without the internet, so the offline checks move the cache aside first:
  1. **Online:** update 0.1.0 to 0.1.1 while reading: "Preparing the speech engine for 0.1.1…", then the restart; it speaks. The engine log says "Using the environment the update prepared", and only that environment is left in `~/Library/Application Support/Voisynk/engines/kokoro`.
  2. **Offline while preparing:** reinstall 0.1.0 (online, it sets itself back up in seconds). Wi-Fi off, cache aside, "Update and restart" (the test feed is on this Mac, so the download works): "Couldn't update to 0.1.1 · …check your internet connection."; 0.1.0 keeps speaking. Wi-Fi on, Retry: it prepares and restarts into 0.1.1.
  3. **Installed by hand offline:** reinstall 0.1.0 online, quit. Wi-Fi off, the cache emptied again, 0.1.1 put in place by hand and opened: "needs the internet once". Wi-Fi on: within about 30 s it sets up and speaks, with nothing pressed.
  4. The cache put back.

## Out of scope

- uv's download cache in `~/Library/Caches` (its own item).
- Intel Macs, Windows and Linux.
- Keeping an older engine running with a newer app.
