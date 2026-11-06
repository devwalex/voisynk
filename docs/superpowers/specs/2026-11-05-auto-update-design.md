# Updates that install themselves

> Status: Draft, for the user's review.
> Date: 2026-11-05
> Sub-project 2 of "item 1" (§23's "Still open": Developer ID, notarization and auto-update for other people's Macs). Sub-project 1 (a build ready for notarization) is folded in here: the installed app is already signed with the hardened runtime (Tauri's default), so what's left of it is a notarization step that runs once Apple credentials exist. Sub-project 3 (an engine update made offline) comes after. The clean-Mac test is skipped for now.

## Goal

A copy of Voisynk finds out when there's a newer version, shows what's new, and on one click updates itself and restarts, without losing its Accessibility and Screen Recording permissions. One command on the user's Mac builds a release and publishes it on GitHub.

## Decisions

| Decision | Choice |
| --- | --- |
| Where releases live | **GitHub Releases on the main repository**, which the user is making public (open source). The app checks `https://github.com/devwalex/voisynk/releases/latest/download/latest.json`. |
| How an update reaches the user | **Ask, then install**: checked at launch and every 6 hours; a menu item and Settings say so; one click downloads, installs and restarts. Rejected: silent installs (a change arriving unannounced), manual checks only. |
| How a release is published | **The script publishes**, with a GitHub token from the keychain. Rejected for now: the script preparing files for a manual upload. |
| The updater | **Tauri's updater plugin** (`tauri-plugin-updater`): it checks the feed, verifies the archive against our update key, replaces the app. `requireSignedVersion` on from the first release: the signature carries the version, so a tampered feed can't pass off an older, validly signed release as new. Rejected: Sparkle (Objective-C to wire into Tauri, its own feed and keys, windows we'd restyle); our own (rewriting the signature check). |
| Signing | **"Voisynk Local"** as today, so permissions survive updates. Developer ID later is a new identity: users will be asked for the permissions once, at that update. |
| Version and notes | **Set through a PR** (`scripts/set-version.sh`, `CHANGELOG.md`); the release script never commits. |

## Layout

```
apps/desktop/src-tauri/src/updates.rs          new: the check schedule, the update's state, installing, when a restart may happen
apps/desktop/src-tauri/src/lib.rs              the plugin; the menu item; the commands; whether a reading is playing
apps/desktop/src-tauri/src/settings.rs         checkForUpdates (default true)
apps/desktop/src-tauri/Cargo.toml              tauri-plugin-updater, semver
apps/desktop/src-tauri/tauri.conf.json         the updater's public key, feed address and requireSignedVersion
apps/desktop/src-tauri/tauri.bundle.json       createUpdaterArtifacts
apps/desktop/src-tauri/capabilities/*.json     the settings window's update commands; the panel's and reader's playing report
apps/desktop/src/settings/UpdatesSection.tsx   new: the Updates section
apps/desktop/src/settings/updates.ts           new: its status lines (pure, tested)
apps/desktop/src/panel/Panel.tsx, src/reader/ReaderWindow.tsx   say when a reading starts and stops playing
apps/desktop/scripts/package.sh                the update archive and its signature; the .dmg notarized when Apple credentials are set
apps/desktop/scripts/release.mjs               new: checks, build, feed, verify, publish (npm run release)
apps/desktop/scripts/release-lib.mjs           new: what it decides: the notes, latest.json, what stops a release (tested)
apps/desktop/scripts/set-version.mjs           new: sets the version everywhere it lives (npm run set-version, tested)
CHANGELOG.md                                   new: the release notes, one section per version
README.md                                      "Making a release": the update key, the token, Apple credentials later
```

## In the app

- **Checking:**
  - At launch, then every 6 hours, while "Check for updates automatically" is on (Settings; on by default). Turning it off stops the timed checks.
  - A check fetches the feed. A version newer than the app's (semantic versioning) is remembered as available. One that isn't newer changes nothing.
  - A failed timed check is logged (`updates: couldn't check: …`) and tried again at the next one, never shown as an error.
- **The menu:** "Update to 0.2.0…" appears above "Settings…" from when an update is found until it's installed (also while it downloads, or after an install failed). It opens Settings, scrolled to the Updates section.
- **Settings, the Updates section:**
  - The current version.
  - "Check for updates automatically".
  - "Check now".
  - A status line, one of:
    - "Voisynk is up to date";
    - "Checking…";
    - "Version 0.2.0 is available", with its notes and "Update and restart";
    - "Downloading… 40%";
    - "Restarts when the reading stops";
    - an error, with Retry.
- **Installing:** "Update and restart" downloads the archive, checks its signature against the public key built into the app, and replaces the app in place.
  - If no reading is playing, Voisynk restarts at once.
  - Otherwise it says "Restarts when the reading stops", and restarts when the reading ends or is paused.
  - The panel and the reader window tell the app when they start and stop playing (a new command); the app restarts only when neither is playing.
- **After the restart:** if the new version changed the engine's packages, the engine update runs as it does today (setup.rs, `installed.json`).
- **Test builds only:** `npm run release -- --local http://127.0.0.1:8765` (or `VOISYNK_UPDATE_FEED` for `package.sh`) merges a test feed into the build's config, and only then is plain `http://` allowed (the plugin's `dangerousInsecureTransportProtocol`). Release builds always use the GitHub address over HTTPS.

## Making a release

1. **Through a PR:**
   - `npm run set-version -w apps/desktop -- 0.2.0` sets the version in `tauri.conf.json`, `Cargo.toml` and `package.json`, and in their lock files.
   - `CHANGELOG.md` gets a section `## 0.2.0`, which becomes the release notes on GitHub and in Settings.
2. **`npm run release -w apps/desktop`** (`apps/desktop/scripts/release.mjs`), on main after the merge. It works in five steps.
   1. **Checks, before building.** It stops, saying which check failed, unless:
      - it's on main, with nothing uncommitted, and level with `origin/main`;
      - there's no `v0.2.0` tag here or on GitHub, unless a draft release for it is waiting (step 5);
      - `CHANGELOG.md` has the version's section;
      - the signing certificate, the update key and its password, and the GitHub token are there.
   2. **Builds** with `package.sh`, which now also makes `Voisynk.app.tar.gz` and its signature (Tauri's `createUpdaterArtifacts`, signed with the update key).
      - With Apple credentials set (Tauri's `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`), Tauri notarizes the app during the build, and `package.sh` notarizes and staples the `.dmg` (`xcrun notarytool submit --wait`, `xcrun stapler staple`).
      - Without them it prints `Not notarized: no Apple credentials` and goes on.
   3. **Writes `latest.json`** (`release-lib.mjs`): the version, the notes, the date, and for `darwin-aarch64` the archive's address (`https://github.com/devwalex/voisynk/releases/download/v0.2.0/Voisynk.app.tar.gz`) and its signature.
   4. **Checks the build:**
      - `codesign --verify --strict --deep` passes on the app;
      - the app's version, `latest.json`'s and the tag agree.
   5. **Publishes:**
      - Tags `v0.2.0` at main's commit and pushes the tag.
      - Creates a draft GitHub release named `Voisynk 0.2.0`, with the notes.
      - Uploads `Voisynk.dmg`, `Voisynk.app.tar.gz` and `latest.json`.
      - Then publishes the release. Until then `releases/latest` still points at the previous one.
      - A run that fails partway leaves the draft and says so. Running again finds the draft by its tag and finishes it, replacing any half-uploaded file.
- **Fixed file names, lasting links:** `releases/latest/download/Voisynk.dmg` is always the newest installer, and `releases/latest/download/latest.json` is always the feed.

## Keys and credentials

- **The update key:**
  - Made once by the user: `npx tauri signer generate -w ~/.tauri/voisynk-updater.key`, with a password.
  - The public half goes into `tauri.conf.json`. The private file stays outside the repository, and its password goes into the keychain.
  - **Backed up** (the file and the password, in a password manager): installed copies accept only updates signed with it. If it's lost, existing users can't auto-update again and must download the `.dmg` by hand.
  - If it leaks, a release signed with the old key can carry a new public key.
- **The GitHub token:** a fine-grained token for `devwalex/voisynk` only, "Contents: read and write" (tags and releases), with an expiry date, kept in the keychain.
- **Apple (later):** an App Store Connect API key, read from the environment when set.
- **Where they're read from:** the script reads the keychain entries with `security find-generic-password -w`; the README's "Making a release" says how to add each one.

## Error handling

| What | What happens |
| --- | --- |
| A timed check fails (offline, GitHub down, a broken `latest.json`) | Logged; tried again at the next check. |
| "Check now" fails | "Couldn't check for updates: …" with Retry. |
| The download stops partway | An error with Retry; the app is unchanged. |
| The archive's signature doesn't match | "The update couldn't be verified"; nothing is replaced. |
| The app runs from the `.dmg`, or from the read-only copy macOS makes of an app opened where it was downloaded ("translocation") | "Move Voisynk to Applications to update". |
| The app's folder isn't writable by the user | The plugin asks for an administrator password, then installs. |
| The feed's version isn't newer | Nothing. |
| A check runs while one is in progress, or during an install | It waits for that one, or is skipped. |
| The new engine needs packages while the Mac is offline | As today: setup fails, with Retry (sub-project 3). |
| `npm run release`: a check fails | Stops before building, saying which. |
| `npm run release`: publishing fails partway | The draft stays; a rerun finishes it. |

## Testing

- **Rust:**
  - the menu's label for each state, and which states make another check wait;
  - the download's percentage;
  - where the app can be replaced from;
  - the plain-words failures;
  - silent only once every window has stopped playing;
  - the new commands, their capabilities, and the setting's default.
  - (Whether a version is newer is the plugin's own semantic-versioning comparison.)
- **Desktop (Vitest):** the Updates section's status lines.
- **The release scripts (Vitest):**
  - `release-lib.mjs`: the notes from `CHANGELOG.md`, `latest.json`, and the message for each check that stops a release;
  - `set-version.mjs` changes the version everywhere and nothing else (over a copy of the files).
- **On the user's Mac, nothing published:**
  1. Build and install 0.1.0.
  2. Build 0.1.1 as a test build whose feed is a local server.
  3. Check:
     - the menu item and the notes appear;
     - "Update and restart" waits while a reading plays;
     - after the restart Settings says 0.1.1, and the permissions are still granted;
     - an archive changed after signing is refused.
- **The first real release:** after the repository is public, when the user decides.

## Out of scope

- An engine update made offline (sub-project 3).
- The Developer ID certificate and notarization itself (they need the Apple account; the release script is ready for them).
- The clean-Mac test.
- Intel Macs, Windows and Linux (only `darwin-aarch64` in the feed).
- Making the repository public, its licence, and checking its history first (the user's; offered separately).
