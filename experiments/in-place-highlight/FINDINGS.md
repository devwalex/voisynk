# In-place highlighting: findings

Spec: `docs/superpowers/specs/2026-10-28-in-place-highlight-probe-design.md`.

Can Voisynk highlight the spoken word on the original text, app by app? The probe asks each app for every selected word's rectangle, outlines them on screen, and writes a report to `reports/`.

## Running the probe

The terminal app that runs it (Terminal, or VS Code for its built-in terminal) needs **Accessibility** and, for `ocr`, **Screen Recording** (System Settings › Privacy & Security).

```bash
cd experiments/in-place-highlight
swift build
.build/debug/probe words              # select text, switch to its app within 3 s
.build/debug/probe words --follow 10  # then scroll, resize or move the window for 10 s
.build/debug/probe ocr                # Vision's word boxes in the front app's window
```

Outlines: **green** plain ranges, **blue** text markers, **purple** walked text markers, **pink** static text, **orange** OCR. After the outlines go, answer "Were the outlines on the words?" with y, n or partly, and add a note if anything looked off (outlines trailing the scroll, a switch's side effects).

Reading the reports:
- **`rangeTextMismatches` above 0** means some ranges sit on other characters, however believable their rectangles. Trust those outlines only as far as the answer says.
- **`shared` above 0** means the app gave the same rectangle for several words (the line's or the element's), which also skews the height checks.
- **Text-marker timings** include two `AXTextMarkerForIndex` calls a word when `wordRanges` is "AXTextMarkerForIndex"; when it's "walked", the walk is in `setupMs` instead. Plain-range timings are the bounds call alone.
- **Chromium may keep its tree** once a switch built it, so a later run can say no switch was needed. Quit and reopen Chrome or VS Code before each `words` run there.

## Results

Runs of 2026-10-28 and 29, macOS 26.4, 78 reports in `reports/`, kept out of git: they hold the selected text, some of it private. "Answer" is what was said after the outlines: y, partly or n. Time per word is the median; for text markers it includes making the word's range.

| App | Word rectangles | Way | Text match | Follows scrolling | Time per word | Switch needed |
| --- | --- | --- | --- | --- | --- | --- |
| Safari 26.4 | **Yes** (y, y, y) | text markers, by index | exact; 0 ranges on other text | yes: 69 and 16 polls with changes, the longest 87 ms | 0.12–0.14 ms | no |
| Chrome 156 | **No** with these two ways (n, n, n); **yes** with static text, below. Plain ranges are all 0×0; every word's marker range gives the whole page's rectangle (the one blue box), 297 of 297 ranges on other text | — | exact | the one box moves with the page | 0.02 ms plain, 0.05 ms markers | no: the tree was already on in every run |
| TextEdit 1.20 | **Yes** (y, y) | plain ranges | exact | yes: 16 polls with changes, the longest 80 ms | 0.04–0.05 ms | no |
| Notes 4.13 | **Yes** (y, y) | plain ranges | exact | yes: 16, the longest 207 ms | 0.04 ms | no |
| Mail 16 (message) | **Yes** (y, y, y, y). In one email every range sat one character over after a leading tab (76 of 76 on other text), too little to see; 2 of 153 in another | text markers, by index | exact or whitespace only | yes: 29, the longest 49 ms | 0.12–0.25 ms | no |
| Mail 16 (compose) | **Yes, partly** (y, partly). The app's text had "1." list numbers the copy didn't, and the match stopped there: 112 of 231 words unmatched | text markers, by index | different at the list | not run | 0.16 ms | no |
| Pages 14.5 | **Yes** (y) | plain ranges | exact | not run | 0.03 ms | no |
| VS Code 1.143 (editor) | **No** (n, n, n) in these runs; **yes** with static text in screen-reader mode, below. The editor gives no text for the selection, with the switch on | — | — | — | — | AXManualAccessibility accepted, didn't help |
| VS Code (Markdown preview) | **No** (n); **yes** with static text, below. The Chromium pattern: plain 0×0, markers all one box | — | whitespace only | — | — | no |
| Terminal 2.15 | **Yes** (y, y; run 2026-10-29) | plain ranges | exact | yes: 6 polls with changes, the longest 18 ms | 0.02–0.03 ms | no |
| iTerm2 3.7.3 | **Partly** (y, y, partly ×6, then y). Where words matched, the rectangles were right. The app's text has NUL characters for tab cells and zero-width spaces (U+200B) the copy doesn't, and the match stops at the first | plain ranges | different | yes: 13–26, the longest 117 ms | 0.03–0.07 ms | no |
| Warp | **No** (n, n). Neither way supported | — | — | — | — | no |
| Preview 11 (PDF) | **No** (n ×5) with these two ways; **yes** with static text, below. The focused element is the document container, which supports neither way | — | — | — | — | no |
| PDF in Chrome | **No** (n, n) with these two ways; **yes** with static text, below. An AXGroup with no text for the selection | — | — | — | — | no |

More apps, run as well:

| App | Word rectangles | Way | Text match | Follows scrolling | Time per word | Switch needed |
| --- | --- | --- | --- | --- | --- | --- |
| Console 1.1 | **Yes** (y, y, y) | plain ranges | exact | yes: 37, the longest 102 ms | 0.04 ms | no |
| DBeaver 26.2 | **Yes** (y, y). A 320-word selection had 71 rectangles off screen (scrolled out of the window) | plain ranges | exact | yes: 10, the longest 291 ms | 0.02–0.03 ms | no |
| IntelliJ IDEA 2026.1 | **Yes** (y, y). Its text comes from AXSelectedText; AXStringForRange gives none | plain ranges | exact | yes: 46, the longest 174 ms | 0.12 ms | no |
| LibreOffice 26.2 (Writer) | **Partly** (y, y, partly, partly, n). Across paragraphs the app's text stops at the first paragraph's end. The n: no focused element | plain ranges | exact, or different at a paragraph | yes: 2, the longest 6 ms | 0.06–0.08 ms | no |
| Messages 26 | **Partly** (y, y, partly, partly). The app's text stops at a line break inside a message | plain ranges | exact, or different at a line break | yes: 24, the longest 27 ms | 0.09–0.14 ms | no |
| Reminders 7 | **Yes** (y, y) | plain ranges | exact | not run | 0.10–0.12 ms | no |
| Journal 2 | **Yes** (y) | plain ranges | exact | not run | 0.09 ms | no |
| Zoom 7.1.9 | **Yes** (y ×5). A 608-word selection had 108 rectangles off screen | text markers, by index | exact | yes: 54–65, the longest 328 ms (608 words) | 0.15 ms | no |
| Slack 4.52 | **No** (n, n, n); **yes** with static text, below. The Chromium pattern; twice the copy had "@channel", the app's text didn't, and nothing matched | — | exact, or different from the first word | — | — | no |
| Obsidian 1.12 | **No** (n, n); **partly** with static text, below. The Chromium pattern | — | different or whitespace only | — | — | AXManualAccessibility |
| MongoDB Compass 1.53 | **No** (n). The Chromium pattern | — | whitespace only | — | — | AXManualAccessibility |
| WhatsApp 26.35 | **No** (n, n). AXStringForRange gives no value | — | — | — | — | no |
| Tips 26.4 | **No** (n). The app reports no focused element | — | — | — | — | — |

A first run in VS Code, LibreOffice, Mail and Zoom also found no focused element; a second run, after clicking into the text, did. The reports don't record which display each run was on.

### Chromium follow-up (2026-10-29)

Chromium failed both ways, so the probe got two more: **text markers, walked** (the markers stepped one character at a time, even where the index works) and **static text** (`AXBoundsForRange` on each `AXStaticText` inside the focused element; see the spec). 17 more runs:

| App | Static text (pink) | Walked text markers (purple) | Follows scrolling | Time per word | Setup |
| --- | --- | --- | --- | --- | --- |
| Chrome 156 | **Yes** (y, y, y: "pink was on the words"). 0 words unmatched, 0 ranges on other text | **No**: 86–125 of 122–130 ranges on other text ("showed in a weird way") | yes: 22 polls with changes, the longest 7 ms | 0.02 ms | 155 static texts in 428 elements, 20 ms |
| Slack 4.52 | **Yes** (y, y, y). Partly (one y, one partly) when a message had an emoji: the copy has ":smile:", the app's text nothing, and the match stopped there | Right in 2 runs, wrong in 3 (up to 53 of 53 ranges on other text; "words I didn't select in purple") | yes: 26, the longest 6 ms | 0.02 ms | 2–10 static texts, 1.4–2.4 ms |
| VS Code (Markdown preview) | **Yes** (y, y, y: "pink was on the words") | **No**: 66 ranges on other text | yes: 8, the longest 10 ms | 0.02 ms | 22 static texts in 53 elements, 2.5 ms |
| Obsidian 1.12 | **Partly** (partly, partly). Right up to two zero-width spaces before a list, where the match stopped | **No** | yes: 8, the longest 3 ms | 0.02 ms | 357 static texts in 586 elements, 21–25 ms |
| Safari 26.4 | **Yes** (y), as good as the indexed markers | **No**: 99 of 116 ranges on other text | not run | 0.08 ms | 70 static texts in 156 elements, 5.6 ms |
| VS Code 1.143 (editor) | **No** (n ×3). The focused element has no children and gives no text, with AXManualAccessibility set | — | — | — | — |
| VS Code (the Claude panel) | **Yes** (y), once static text looked only under the selection's common ancestor (`0edadaa`). Before that, a long conversation had more than 5,000 elements before the selection was reached (partly, partly) | **No** | — | — | — |

| PDF in Chrome 156 | **Yes** (y): 253 words, 0 on other text, 0.02 ms a word, follows scrolling (4 polls with changes) | **No**: 253 of 253 on other text | | | 7 static texts in 15 elements, 4 ms |
| PDF in Brave 1.86 (Chromium 144) | **Yes** (y): 262 words, 5 of them 0×0. No text markers, so it looked from the focused element and reached the 5,000-element limit, but the selection came before it | — | yes: 10 polls with changes | 0.02 ms | 2,722 static texts in 5,000 elements, 221 ms |
| Brave 1.86 (web pages) | **No** (n, n, n): the right text, 0 ranges on other text, but every rectangle 0×0 at one point. No switch was tried: the probe only tried one when there was no text | **No**: "just the purple box" | — | — | 14–23 static texts, 5–8 ms |

| Brave 1.86 (web pages), after the switch change | **No** at 13:16 (n, "no outline at all"): 0×0 again, and Brave accepted neither switch (the report lists only the switches an app accepts). **Yes** from 13:17 on, with no switch (y ×5, one partly where the copy and the app's text parted and the match stopped) | Wrong in most runs | yes: 6–11 polls with changes, the longest 21 ms | 0.02 ms | 1–77 static texts, 2–10 ms; one long page reached the limit after 3,292, 215 ms, but the selection came first |
| Preview 11 (PDF) | **Yes** (y ×4). No markers, so it looks from the focused element: 528–1,031 static texts in 1,644–2,453 elements, 84–516 ms | — | yes: 82 polls with changes, the longest 61 ms | 0.02 ms | |
| Preview 11 (an image, read with Live Text) | **No** (n, n). The copy gives Live Text's text, but there's no static text | — | — | — | |

Brave's 0×0 rectangles weren't fixed by the switch: Brave refused both. The page was reloaded between the 13:03 and the 13:16 runs. Before the reload, three runs over two minutes all got 0×0, so asking again didn't help. After it, the first run (13:16) still got 0×0, and every run from 13:17 on got real rectangles. The likeliest reading: Chromium only lays out word positions for a page loaded after something has asked it for positions, and a page already open stays 0×0 until it's reloaded. Voisynk can't reload the reader's page, so step 2 falls back to OCR when every rectangle is 0×0, and could ask the browser for positions early (when it comes to the front), so pages opened after that have them. That early asking is untested. Whether a fresh Chrome needs a switch is still open: Brave wouldn't take one, and Chrome couldn't be quit.

**The VS Code editor in screen-reader mode** (`"editor.accessibilitySupport": "on"`), 2026-10-29. The same Package.swift selection, both ways each time:

| `editor.editContext` | Top to bottom | Bottom to top |
| --- | --- | --- |
| **true** (the default) | **Yes** (y): static text, one AXStaticText holding the selection, every word right; plain ranges 0×0 | **Yes** (y): static text right again. The outlines outside the editor (tabs, terminal) were the walked markers, all 59 ranges on other text |
| **false** | **No** (n): plain ranges exact, but every outline one selection's height plus a line below the text (434 against 146 pt, 16 lines of 18 pt) | **Yes** (y): plain ranges right |

With `editContext` off, VS Code gives the text through a hidden text box placed at the cursor's line, and the rectangles are where the words sit in that box; with it on, the text is one static text laid out where the editor draws it. Earlier runs with the default settings gave no text at all (the focused element had no children); what changed between those and these, other than a window reload, isn't known.



Static text's ask-back counted 0 ranges on other text in every run; the answers back that up.

### OCR

| Screen | Word boxes | Time per word | Recognition |
| --- | --- | --- | --- |
| A browser page (Chrome) | **Yes** (y, y): 342 and 387 words, each boxed. Every word in the window is boxed, the tabs and menus too, not only the selection | 0.01 ms | 0.69–1.03 s |
| A PDF (Preview) | **Yes** (y): 43 words, the window's title and toolbar too | 0.01 ms | 0.34 s |
| VS Code editor | **Yes** (y): 667 words, the whole window | 0.01 ms | 0.97 s |

## From building the probe (2026-10-28)

- **TextEdit, run in the prototype:** plain ranges gave all 21 words' rectangles, exactly on the words (checked on a screenshot), at 0.04–0.06 ms a word; it doesn't offer text markers. `--follow` for 2 s: 20 polls, the longest 5.3 ms. OCR on the same window: every word's box exactly on it, 0.87 s to recognise the window, then 0.01 ms a word.
- **A first run right after TextEdit launched** outlined the words 466 pt left of where the text was drawn (the right height, the right spacing). A second run was exact. Most likely the new window moved after its rectangles were read. Watch for rectangles that go stale while a window settles; `--follow` shows whether the app reports the move.

## Recommendation for step 2

**Build in-place highlighting on three Accessibility ways, tried in order, with OCR for the apps that give nothing and the panel for anything still left over.**

1. **Plain ranges, for AppKit text views.** TextEdit, Notes, Pages, Console, DBeaver, IntelliJ, Reminders, Journal, and Messages and LibreOffice within a paragraph: exact rectangles at 0.02–0.14 ms a word, with no switch. Read the text from AXStringForRange, or from AXSelectedText when that has the selection's length (IntelliJ).
2. **Text markers by index, for WebKit.** Safari, Mail and Zoom: exact at 0.12–0.25 ms a word. Ask each word's range back for its text, as the probe does. When it's off (Mail, after a leading tab), shift the offsets until it matches, and drop the word if it doesn't.
3. **Static text, for Chromium, Electron and PDFs.** Chrome, Brave, Slack, VS Code's previews and Claude panel, the VS Code editor in screen-reader mode, and PDFs in Preview, Chrome and Brave: each word right at 0.02 ms, after 2–25 ms to collect the static texts on a page (up to 0.5 s for a long PDF), and it follows scrolling. When every rectangle comes back 0×0 (Brave, on a page opened before anything asked for positions), use OCR for that page. It worked in Safari too, so it's also the fallback when the markers' ask-back fails. Collect the static texts once for each reading, with a limit, and again only when the page changes. Set AXManualAccessibility for Electron apps (Obsidian, Compass needed it). Walking the markers is out: it put most ranges on other text in Chrome and in Safari.
4. **OCR for the apps that give nothing.** Images (Preview's Live Text), Warp, WhatsApp, and the VS Code editor when it isn't in screen-reader mode. In screen-reader mode (`editor.accessibilitySupport` on, `editor.editContext` left on) the editor works with static text, either way the text was selected. It boxed every word, but it takes 0.3–1 s to recognise a window and it boxes the whole window. Step 2 has to find the selected text inside the recognised text to box only those words, and run it again after a scroll, since it can't follow.
5. **Match the texts more forgivingly.** Ignore NUL, U+200B and U+FFFC, which iTerm2, Chrome, Obsidian and Slack put in the app's text, and pick up again after a difference instead of stopping. Then one "@channel", ":smile:" or "1." doesn't leave every later word unmatched. That's what turned Obsidian, Slack, iTerm2 and Mail compose into "partly". Words still unmatched go without an outline, and the panel shows them.
6. **Follow only the spoken word.** Asking every word again each 100 ms took up to 330 ms for 600 words (Zoom, DBeaver). Asking one word takes 0.02–0.25 ms, so step 2 asks for the current word's rectangle when it changes and on scroll, and hides an outline that falls outside the window.
7. **Retry the focused element.** Five apps had no focused element on a first run. Ask again after a short wait before falling back to the panel.

Still untested: whether a fresh Chrome needs its switch (its tree was already on in every run, and Brave refused both switches); whether asking a Chromium browser for positions early gives the pages opened after it real rectangles; and why the VS Code editor gave no text in the first runs.
