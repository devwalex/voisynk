# A README for users

> Status: Built (plan docs/superpowers/plans/2026-11-30-readme.md, decision log §41).

Launch list item 7. The README is the page people land on (the user's choice over a separate website), so it becomes a page for people who want to use Voisynk; everything for developers moves, unchanged, to `DEVELOPMENT.md`.

## Decisions (the user's)

- **The GitHub page is the download page;** a website may come later.
- **The pitch isn't tied to the Mac:** "Reads any text aloud, and highlights each word as it speaks. Free, private, works offline." Only the download line says what's available: "Available for Mac now. Windows and Linux are planned."
- **The size is said once,** in Install and What you need, as "about 600 MB", downloaded once, then offline. It was "1.2 GB": that's the space it takes on disk; the download is about 600 MB (the model and voices 330 MB, PyTorch 127 MB, Python and the other packages about 130 MB, from `uv.lock` and the catalog). The `.dmg` (the Download button) is measured from a real build.
- **An animated GIF** at the top: a reading in an app, the highlight moving word by word, the bar in the corner. The user records it; it's made small with ffmpeg (`docs/readme/reading.gif`).
- **The user sees the README before it's pushed.**

## The page, top to bottom

1. Logo, name, the pitch; **Download for Mac** (`releases/latest/download/Voisynk.dmg`) with "Apple Silicon · macOS 15.2 or later · <size>" and the line on other platforms; the GIF.
2. **What it does:** ⌥Space reads a selection anywhere; ⌥⇧Space picks text off the screen (pictures, PDFs); each word highlighted where you read, in your colour and style, or in the panel where an app can't show it; natural voices, speed, click a word to read from there.
3. **Install:** drag into Applications; it lives in the menu bar; setup asks for two permissions and downloads the voice once (about 600 MB) while you choose; it asks before installing an update.
4. **What you need:** Apple Silicon, macOS 15.2+, internet the first time, about 1.5 GB free.
5. **Privacy:** nothing about you or what you read is sent; no account, no tracking; the voice runs on the Mac; online by itself only to check for updates (can be turned off); a problem report is seen in full first, never includes what was read, sent only on Send.
6. **The two permissions** in plain words, and that they can be turned off.
7. **Help:** the shortcut does nothing; the highlight doesn't show; changing the voice and speed; uninstalling (the app and its four folders); reporting a problem.
8. **Licence, Credits** (as now), and one line pointing to `DEVELOPMENT.md`.

## Not included

A roadmap and comparisons with other apps; a website; translations.

## Testing

The page reads well on GitHub (the user's look before the push); every link and image resolves; no "1.2 GB" left; `DEVELOPMENT.md` holds the developer sections unchanged apart from the size.
