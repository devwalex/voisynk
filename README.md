<p align="center">
  <img src="assets/brand/app/voisynk-icon-256.png" alt="" width="96" height="96">
</p>

<h1 align="center">Voisynk</h1>

<p align="center">
  Reads any text aloud, and highlights each word as it speaks.<br>
  Free, private, works offline.
</p>

<p align="center">
  <a href="https://github.com/devwalex/voisynk/releases/latest/download/Voisynk.dmg"><b>Download for Mac</b></a><br>
  <sub>Apple Silicon · macOS 15.2 or later · 32 MB</sub><br>
  <sub>Available for Mac now. Windows and Linux are planned.</sub>
</p>

<p align="center">
  <img src="docs/readme/reading.gif" alt="Voisynk reading a paragraph aloud: each word is highlighted as it's spoken, and a small reading bar sits in the corner of the screen" width="720">
</p>

## Watch the demo

<p align="center">
  <a href="https://youtu.be/CEkwEDZzNCo"><img src="https://img.youtube.com/vi/CEkwEDZzNCo/maxresdefault.jpg" alt="Watch the Voisynk demo on YouTube" width="560"></a><br>
  <sub>A short tour of Voisynk, with sound. Opens on YouTube.</sub>
</p>

## What it does

- **Select text anywhere and press ⌥Space.** Voisynk reads it aloud: a web page, an email, a document, a message.
- **Or press ⌥⇧Space and pick text straight off the screen,** even in a picture, or a PDF that won't let you select it.
- **Each word lights up as it's spoken,** right where you're reading, in the colour and style you choose. Where an app can't show it, a small panel shows the text with the highlight instead.
- **Natural voices** at the speed you like. Click a word to read from there.

## Install

1. Download Voisynk, open the file, and drag Voisynk into your Applications folder.
2. Open Voisynk. It lives in the menu bar at the top of your screen, not in the Dock.
3. Setup takes you through the rest: it asks for two permissions (below), and downloads the voice once, about 600 MB, while you choose your shortcut and how the highlight looks.

When there's a new version, Voisynk asks before installing it.

## What you need

- A Mac with Apple Silicon (M1 or later), on macOS 15.2 or later.
- An internet connection the first time you open it. After that, Voisynk works offline.
- About 1.5 GB of free space.

## Privacy

Voisynk sends nothing about you or what you read. There's no account and no tracking, and the voice runs on your Mac. The only time it goes online by itself is to check for a new version, which you can turn off in Settings → Updates.

If something goes wrong, you can send a problem report: you see everything in it first, it never includes what you read, and nothing is sent unless you click Send.

## The two permissions

- **Accessibility** lets Voisynk read the text you select, and highlight the words in the app you're reading.
- **Screen Recording** lets it read text off the screen when you pick it with ⌥⇧Space. Nothing is recorded or kept: it looks once at the part you pick.

You can turn either off at any time in System Settings → Privacy & Security. Voisynk tells you when a feature needs one.

## Help

**Nothing happens when I press the shortcut.**
Check that Voisynk is allowed in System Settings → Privacy & Security → Accessibility. A coloured dot on Voisynk's menu bar icon means something needs your attention: click the icon to see what. If another app uses the same keys, choose another shortcut in Voisynk's Settings → General.

**The highlight doesn't show on the text.**
Some apps don't let other apps see where their words are. Voisynk then shows the text in its panel, with the highlight there. Picking the text off the screen (⌥⇧Space) works in more apps.

**How do I change the voice or the speed?**
With the voice and speed buttons on the reading bar. How the highlight looks is in Settings → Highlight.

**How do I uninstall Voisynk?**
Quit it from its menu bar icon, then drag Voisynk from Applications to the Trash. To remove the voice and everything else it saved, also delete these folders (in Finder: Go → Go to Folder…):

- `~/Library/Application Support/Voisynk`
- `~/Library/Application Support/dev.voisynk.desktop`
- `~/Library/Caches/Voisynk`
- `~/Library/Logs/Voisynk`

**Something else?**
[Tell us about it](https://github.com/devwalex/voisynk/issues), or use "Report this problem" in Voisynk when it shows an error.

## Licence

Voisynk is under the [MIT licence](LICENSE).

The app includes other open-source software, each under its own licence: `Voisynk.app/Contents/Resources/THIRD_PARTY_NOTICES.txt` lists them, with their licences in full.

## Credits

- The voice is [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), with [misaki](https://github.com/hexgrad/misaki) (Apache-2.0) turning words into sounds.
- misaki uses [espeak-ng](https://github.com/espeak-ng/espeak-ng) and [phonemizer](https://github.com/bootphon/phonemizer), both GPL-3.0. Voisynk doesn't include them: setup downloads them onto your Mac, with the rest of the voice engine, each under its own licence.

## Building Voisynk

To build Voisynk yourself or help make it, see [DEVELOPMENT.md](DEVELOPMENT.md).
