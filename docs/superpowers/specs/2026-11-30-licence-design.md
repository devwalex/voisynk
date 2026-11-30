# Voisynk's licence: MIT, with the notices for what the app ships

> Status: Built (plan docs/superpowers/plans/2026-11-30-licence.md, decision log §40).

Launch list item 3. The user chose **MIT** (over GPL-3 and Apache-2.0), with "Copyright (c) 2026 Usman Salami".

## Why the choice was free

Setup downloads the voice engine on the user's Mac: Kokoro and misaki (Apache-2.0), PyTorch, transformers, spaCy and others (Apache, MIT, BSD), num2words (LGPL), and **phonemizer and espeak-ng (GPL-3)**, which the engine's scripts load into their process. Voisynk's code is open source under a licence GPL-3 can be combined with (MIT is), so the GPL pieces are no obstacle; keeping Voisynk closed would have been. Voisynk doesn't include any of them: setup downloads each under its own licence.

## What changes

1. **`LICENSE`** at the repo's root: the MIT text, "Copyright (c) 2026 Usman Salami".
2. **The licence named where tools look:** `"license": "MIT"` in `package.json`, `core/package.json`, `interfaces/browser/package.json`, `apps/desktop/package.json`; `license = "MIT"` in `apps/desktop/src-tauri/Cargo.toml` (with `publish = false`, so the notices skip Voisynk's own crate) and in `adapters/speech/kokoro/pyproject.toml`.
3. **`THIRD_PARTY_NOTICES.txt` inside the app** (`Contents/Resources`), made by `package.sh` at each build, so it never goes stale:
   - uv's licence (its download has no licence file, so a copy of uv's MIT licence is kept in the repo, `apps/desktop/notices/uv-LICENSE-MIT`);
   - the front-end packages bundled into the app's pages: `apps/desktop`'s dependencies and theirs, from `node_modules`, each with its own licence file (Voisynk's own packages left out); a package without one stops the build;
   - the Rust crates, by **cargo-about** (`apps/desktop/notices/about.toml`, `about.hbs`): the app's crates for Apple Silicon, without build and dev dependencies; the licences accepted are the seven they use today (MIT, Apache-2.0, BSD-3-Clause, ISC, MPL-2.0, Unicode-3.0, Zlib), so a crate with another licence stops the build until it's looked at.
   - Building needs cargo-about (`cargo install cargo-about --locked --features cli`): `package.sh` says so when it's missing, and the README lists it.
4. **The README** gets a Licence section and Credits: Kokoro (Apache-2.0) for the voice, misaki, and espeak-ng and phonemizer (GPL-3), which setup downloads under their own licences and Voisynk doesn't include.

## Not included

- A "Licences" screen in the app: the file in the app is what the licences ask for.
- Notices for the voice engine's packages: Voisynk doesn't ship them; setup downloads each with its own licence.

## Testing

- `package.sh` builds the app with `Contents/Resources/THIRD_PARTY_NOTICES.txt` holding uv, React and the other front-end packages, and the Rust crates (Tauri among them), with no HTML escapes in the text.
- The tests, tsc and clippy still pass.
