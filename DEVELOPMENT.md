# Developing Voisynk

Building Voisynk, running it from the source, and making a release. For what Voisynk is and how to use it, see the [README](README.md); for why it's built this way, [PROJECT_DEFINITION.md](PROJECT_DEFINITION.md), [ARCHICTECTURE.md](ARCHICTECTURE.md) and [TECHNICAL_DECISION.md](TECHNICAL_DECISION.md).

## Layout

| Folder | What it is |
| --- | --- |
| `core/` | `@voisynk/core`: speakable text, sentences and word timing; speech documents made piece by piece through a `SpeechEngine`; and a `Reader` that plays them, driving audio through an `AudioPort`. TypeScript, no DOM or Node. |
| `interfaces/browser/` | `@voisynk/browser`: Core's adapters for a web view: audio through an `<audio>` element, the speech engine over HTTP, and voice labels. |
| `apps/desktop/` | The desktop app (Tauri + React): a macOS menu-bar app that reads selected text, a part of the screen, the clipboard or a file, with the moving word highlighted in a small panel. |
| `adapters/speech/kokoro/` | The Kokoro speech engine: a local Python HTTP server behind Core's `SpeechEngine`. |
| `adapters/macos/` | `voisynk-mac`, the desktop app's macOS helper (Swift): the selected text, the text in part of the screen (on-device OCR), and permissions. |
| `experiments/day3-timing/` | The Day 3 experiment: Kokoro speech generation (`speech/`) and a test page (`web/`) that uses Core. See its [FINDINGS.md](experiments/day3-timing/FINDINGS.md). |
| `docs/superpowers/` | Design specs and implementation plans. |

## Commands

Run these from the repo root, which is an npm workspace with one lockfile.

```bash
npm install                                  # installs every workspace (Node 24)
npm test                                     # tests for every workspace
npm run typecheck                            # typecheck for every workspace
npm test -w core                             # Core's tests only
npm run dev -w experiments/day3-timing/web   # the experiment page
```

The page reads text through the local speech engine. Start it in a second terminal (it needs [uv](https://docs.astral.sh/uv/); the first run downloads about 1 GB of Python packages and the Kokoro model):

```bash
cd adapters/speech/kokoro
uv run server.py                             # http://127.0.0.1:8787, cached in ~/Library/Caches/voisynk/speech
uv run server.py --help                      # --device (GPU when there is one), --no-warm-up, --log-level, --idle-exit,
                                             # and for the desktop app: --allow-origin, --exit-with, --keep-warm, --models-dir,
                                             # --voice (warmed up first, and kept warm)
uv run python -m unittest                    # the engine's tests (no model needed)
```

### The desktop app (macOS 15.2 or later)

It needs [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/) and Xcode's Swift. The app sets the speech engine up and starts it itself. Its first start downloads Python, the engine's packages and the Kokoro model (a download of about 600 MB, 1.3 GB on disk) into `~/Library/Application Support/Voisynk Dev`, with a step-by-step setup window showing the progress (and a coloured dot on the menu bar icon while it sets up); later starts need no network. Setup shows at each launch until it is finished: to see it again, quit Voisynk and set `"setup": "started"` in `~/Library/Application Support/dev.voisynk.desktop/settings.json`.

```bash
(cd adapters/macos && swift build -c release)   # the macOS helper; swift test runs its tests
# The app prefers the release build when there is one, so rebuild with -c release after changing the helper.
cd apps/desktop
npx tauri dev                                    # the menu-bar app: ⌥Space reads the selection, ⌥⇧Space picks from the screen
(cd src-tauri && cargo test)                     # the app's Rust tests
```

One Rust test runs the real engine (a report built from its log holds nothing it read): it needs the engine's `.venv` (`cd adapters/speech/kokoro && uv sync`) and Kokoro's model in the Hugging Face cache, which the engine downloads when it starts with `uv run server.py`.

"Report this problem" sends to a Sentry project whose key (its DSN) is read when the app is built: `VOISYNK_SENTRY_DSN="https://…" npx tauri dev`, and the same for `npm run package` and `npm run release`. A build without it shows no Report buttons and sends nothing. In that Sentry project, once (Settings → Security & Privacy): turn on "Prevent Storing of IP Addresses", and add `lines` and `detail` to "Safe Fields". Voisynk cleans those itself; without them, Sentry's password rule blanks the whole log whenever a line holds a word such as "token" (a package called `tokenizers`) or "secret".

Launch at login only works with a built app (below); turn it off before going back to `tauri dev`, as a dev build's login item opens blank windows.

Only one copy of Voisynk runs at a time: opening it again opens Settings in the copy that runs. A development copy and an installed Voisynk count as one, so quit an installed Voisynk before `tauri dev` (otherwise `tauri dev` opens its Settings and stops).

macOS asks for Accessibility (to read the selection) and Screen Recording (to read the screen). While developing, it gives them to the app Voisynk was started from, such as Terminal or VS Code. The engine's log, with a header for each reading, is in `~/Library/Logs/Voisynk/engine.log` (`~/Library/Logs/Voisynk Dev/engine.log` under `tauri dev`).

### Building Voisynk.app

```bash
APPLE_SIGNING_IDENTITY="Voisynk Local" npm run package -w apps/desktop
```

This builds `Voisynk.app` and `Voisynk_0.1.0_aarch64.dmg` (Apple Silicon) in `apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle/`, as `macos/Voisynk.app` and `dmg/Voisynk_0.1.0_aarch64.dmg`, with the helper, a pinned `uv` and the engine's code inside the app. Install it by dragging Voisynk.app into Applications, and update it by dragging the new one over it: the settings, the installed engine and the speech cache live outside the app, and stay. On its first launch the app downloads the speech engine into `~/Library/Application Support/Voisynk` (a download of about 600 MB, 1.3 GB on disk) and works offline after that. uv's download cache, `~/Library/Caches/Voisynk/uv`, is safe to delete.

The disk image's window shows how to install: Voisynk on the left, an arrow, Applications on the right (`scripts/make-dmg.sh`, with dmgbuild pinned in `apps/desktop/dmg/`; the picture is `assets/brand/dmg/`). To re-make only the disk image from an app already built: `apps/desktop/scripts/make-dmg.sh <path/to/Voisynk.app> <out.dmg>`. The first build fetches Python and dmgbuild, so it needs the network; building the disk image needs macOS 14 or newer. `apps/desktop/scripts/make-dmg.test.sh` checks it on a stand-in app.

`bash apps/desktop/scripts/uninstall.test.sh` checks the uninstall script (with stand-ins: it never touches this Mac's files, permissions or Trash).

Building needs [cargo-about](https://github.com/EmbarkStudios/cargo-about) (`cargo install cargo-about --locked --features cli`), which lists the licences of the Rust crates in the app's `THIRD_PARTY_NOTICES.txt`.

The app is signed with a certificate of your own, so that macOS keeps its Accessibility and Screen Recording permissions from one build to the next. Make it once, in Keychain Access:
1. Keychain Access → Certificate Assistant → Create a Certificate…
2. Name: `Voisynk Local`; Identity Type: Self-Signed Root; Certificate Type: Code Signing; tick "Let me override defaults" and set the validity period to 3650 days (a certificate expires after a year by default, and a new one makes macOS ask for the permissions again). Create.
3. Open the new certificate, and under Trust set Code Signing to Always Trust.

The first build asks for keychain access to the certificate: choose Always Allow.

`APPLE_SIGNING_IDENTITY="-"` signs ad-hoc instead: the app works, but macOS asks for its permissions again after every update.

With the update key (below), the build also signs an update archive (`macos/Voisynk.app.tar.gz`); without it, the app is built without one.

### Making a release

Every copy of Voisynk checks `https://github.com/devwalex/voisynk/releases/latest/download/latest.json` at launch and every 6 hours, and offers a newer version in its menu and in Settings. Releases are published from this Mac.

Once, before the first release:
1. The update key, which signs every update (copies of Voisynk accept only updates signed with it):
   ```bash
   npx tauri signer generate -w ~/.tauri/voisynk-updater.key          # asks for a password
   security add-generic-password -T "" -s voisynk-updater-key -a "$USER" -w  # asks for that password again
   ```
   Paste the password from a password manager at all four prompts: a typo at a hidden prompt makes a key whose password no one knows. `-T ""` trusts no program with the saved password: each time something reads it (the release, the check below), macOS asks first. Click **Allow**, not Always Allow, which would trust that program from then on; deny a request you didn't expect. Check that the key and the saved password match (it prints MATCH):
   ```bash
   echo test > /tmp/vk-test.txt && TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(security find-generic-password -s voisynk-updater-key -w)" npx tauri signer sign -f ~/.tauri/voisynk-updater.key /tmp/vk-test.txt >/dev/null 2>&1 && echo MATCH || echo "NO MATCH"
   ```
   Don't open the key file in an editor: an editor with an assistant may pass what's open or selected along. To replace a key, add `-f` to `generate` and `-U` to `security add-generic-password`.
   Its public half, `~/.tauri/voisynk-updater.key.pub`, goes in `apps/desktop/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`) through a PR. **Back up the key file and its password**, in a password manager: if they're lost, no installed copy can update itself again, and everyone has to download the new version by hand.
2. A GitHub token: GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token, with access to `devwalex/voisynk` only, the permission Contents: Read and write, and an expiry date. Then:
   ```bash
   security add-generic-password -s voisynk-github-token -a "$USER" -w  # paste the token
   ```
3. The repo public (GitHub → Settings → General → Danger Zone → Change visibility). The download, the app's update check and the uninstall command all fetch from the releases without signing in.

Each release:
1. Through a PR: `npm run set-version -w apps/desktop -- 0.2.0`, and a `## 0.2.0 · 14 February 2027` section (the version, then the day it goes out) in `CHANGELOG.md`, whose text becomes the release's notes (Settings shows them too).
2. Once it's merged, on main, with the Developer ID, the notarization key and the Sentry key set (see Notarization below, and "Report this problem" above):
   ```bash
   APPLE_SIGNING_IDENTITY="Developer ID Application: …" APPLE_API_ISSUER=… APPLE_API_KEY=… APPLE_API_KEY_PATH=… \
   VOISYNK_SENTRY_DSN="https://…" npm run release -w apps/desktop
   ```
   It checks that everything is in place, and stops without any of those three: a release must open on any Mac and be able to report problems. Then it builds, signs and notarizes the app and its update, and publishes `Voisynk.dmg`, `Voisynk.app.tar.gz`, `latest.json` and `uninstall.sh` as the newest release. If it stops partway, run it again: it finishes the draft it left.

`https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg` is always the newest installer.

To try an update without publishing anything, `npm run release -w apps/desktop -- --local http://127.0.0.1:8765` builds a test app that checks that address instead of GitHub, and prints how to serve its update there.

Notarization: set `APPLE_SIGNING_IDENTITY` to the Developer ID certificate ("Developer ID Application: …", from `security find-identity -v -p codesigning`), and `APPLE_API_ISSUER`, `APPLE_API_KEY` and `APPLE_API_KEY_PATH` to an App Store Connect API key (its .p8 file stays outside the repo). The app and the disk image are then signed and notarized as they're built, and the build stops unless Gatekeeper accepts the disk image as Notarized Developer ID; without the key, `npm run package` says it isn't notarized and carries on (`npm run release` won't start without it). The first signing asks for the Mac's login password: Always Allow lets `codesign` use the Developer ID key from then on.

### The website

`apps/web` is voisynk.app: a static Astro site. `npm run dev -w apps/web` serves it while you work; `npm run build -w apps/web && npm run preview -w apps/web` serves the built site at http://localhost:4321/.

It's hosted on Cloudflare Pages, which builds it from GitHub on every push to main. Once, in the Cloudflare dashboard:
1. Workers & Pages → Create → Pages → Connect to Git, and pick `devwalex/voisynk`.
2. Build settings: Framework preset "None"; Build command `npm run build -w apps/web`; Build output directory `apps/web/dist`; Root directory left empty (the repo root, so the workspace installs from the root `package-lock.json`). Node comes from `.node-version`.
3. Settings → Build → Build watch paths, Include: `apps/web/*`, `CHANGELOG.md`, `apps/desktop/src-tauri/tauri.conf.json`, `package-lock.json`, `.node-version`, so the site rebuilds only when something it shows changes.
4. Metrics → Web Analytics → Enable. Cloudflare adds its beacon to every page from the next deployment; nothing in the code changes. The Privacy page describes it, so keep the two in step.
5. At launch, with release 0.1.0 (the Download button needs it): Custom domains → Set up a domain → `voisynk.app`.

The site reads the version from `tauri.conf.json` and What's new from `CHANGELOG.md`, so merging a release PR rebuilds it with no other change.

Downloads are counted by GitHub. `Voisynk.dmg` counts new downloads; `Voisynk.app.tar.gz` counts updates installed by the app:
```bash
curl -s https://api.github.com/repos/devwalex/voisynk/releases | grep -E '"name"|download_count'
```

`experiments/day3-timing/generate-all.sh` still generates audio ahead of time into `experiments/day3-timing/out/` (gitignored); the page no longer needs it.
