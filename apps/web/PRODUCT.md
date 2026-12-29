# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Astro (user's choice, 2026-12-03), static output, in this monorepo as `apps/web`. Hosting is undecided; the domain voisynk.app is the user's and has no DNS yet.

## Users

Everyday Mac readers: people who read a lot on screen (articles, email, documents, PDFs) and would rather listen while following along. A general audience, not specialists; they arrive from a link, a directory listing or a search, decide in seconds, and download a Mac app.

## Product Purpose

Voisynk is a free, private Mac app that reads any text aloud and highlights each word as it's spoken, so the reader can listen and follow the words at once. The site's job is to make that understood at a glance and get the visitor to download it. Success: a first-time visitor knows what it does, believes it's safe and free, and clicks Download.

## Positioning

What Voisynk does that its neighbours don't, all four confirmed by the user:

- **The highlight is in place.** Each word lights up right where you're reading, in the app itself; where an app can't show it, a small panel shows the text with the highlight instead. Speechify, macOS's Speak Selection and Hearby read aloud without following each word in the app.
- **Free and open source.** No subscription, no account; MIT-licensed, code on GitHub.
- **Private and offline.** The voice runs on the Mac; nothing you read leaves it.
- **Reads anything.** A selection (⌥Space), text picked straight off the screen, even in a picture or a PDF that won't let you select it (⌥⇧Space), the clipboard, or a text file.

## Operating Context

- A menu-bar app: it lives in the menu bar at the top of the screen, not the Dock. A small reading bar sits in a corner of the screen while it reads (play/pause, speed, voice).
- Shortcuts: ⌥Space reads the selection; ⌥⇧Space picks text off the screen. Hold ⌥ and click a word to read from there.
- Install: download a disk image, drag Voisynk into Applications, open it; setup asks for two permissions (Accessibility, Screen Recording) and downloads the voice once, about 600 MB, then it works offline.
- Updates: Voisynk checks for a new version and asks before installing it.

## Capabilities and Constraints

- Requirements: a Mac with Apple Silicon (M1 or later), macOS 15.2 or later; internet the first time; about 1.5 GB free space. The download is about 32 MB.
- Voices: Kokoro (Apache-2.0), run on the Mac; several voices and adjustable speed.
- Online by itself only to check for updates (can be turned off in Settings → Updates). The voice download happens once at setup. A problem report is sent only when the user clicks Send, shows its contents first, and never includes what was read.
- Download link (always the newest): `https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg`.
- Mac only today. Windows and Linux are planned, not available.
- Notarized by Apple (Developer ID, 2026-12-23). On first open macOS only asks once whether to open an app downloaded from the internet; the user clicks Open. No Open Anyway steps.
- Uninstall is one step: Settings → General → "Uninstall…" asks once, then removes Voisynk, its voice, its settings and its permissions, and moves the app to the Trash. If the app is already deleted: `curl -fsSL https://github.com/devwalex/voisynk/releases/latest/download/uninstall.sh | bash` (works from the first release that includes it). The README's uninstall answer is the source wording.
- Version: 0.1.0, the first release. `CHANGELOG.md` at the repo root is the source of each version's notes.
- Site pages agreed: home, privacy, changelog (from `CHANGELOG.md`), help (from the README's help content).
- Undecided: hosting; final headline wording; whether the site uses any analytics (none would match the app's privacy promise).

## Brand Commitments

- Name: Voisynk. Logo: the V-and-bars mark (`assets/brand/`); brand blues `#0054DF` and `#0B82FB`; favicons and web icons in `assets/brand/web/`.
- Voice: plain words, short sentences, no technical jargon for users (as in the README and the app). Honest claims only.

## Evidence on Hand

- A short demo video on YouTube: https://youtu.be/CEkwEDZzNCo (with `docs/readme/demo.jpg` as its thumbnail).
- `docs/readme/reading.gif`: Voisynk reading a paragraph with each word highlighted and the reading bar in a corner.
- The app itself, which can produce real speech and word timings for any text (for a live demo on the site).
- Absent, and not to be invented: testimonials, user counts, download numbers, ratings, press, customer logos, benchmarks.

## Product Principles

1. Show it reading; don't just say it. The highlight following the voice is the product.
2. Honest and checkable: every privacy and price claim is literally true and can be verified.
3. Plain words for everyday readers; no jargon on the page.
4. Free means free: no upsell, no account.

## Accessibility & Inclusion

The product helps people who read better while listening. The site should be readable and usable with VoiceOver and the keyboard, respect Reduce Motion, and never autoplay sound.
