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

Outlines: **green** plain ranges, **blue** text markers, **orange** OCR. After the outlines go, answer "Were the outlines on the words?" with y, n or partly, and add a note if anything looked off (outlines trailing the scroll, a switch's side effects).

Reading the reports:
- **`rangeTextMismatches` above 0** means some ranges sit on other characters, however believable their rectangles. Trust those outlines only as far as the answer says.
- **`shared` above 0** means the app gave the same rectangle for several words (the line's or the element's), which also skews the height checks.
- **Text-marker timings** include two `AXTextMarkerForIndex` calls a word when `wordRanges` is "AXTextMarkerForIndex"; when it's "walked", the walk is in `setupMs` instead. Plain-range timings are the bounds call alone.
- **Chromium may keep its tree** once a switch built it, so a later run can say no switch was needed. Quit and reopen Chrome or VS Code before each `words` run there.

## Results

| App | Word rectangles | Way | Text match | Follows scrolling | Time per word | Switch needed |
| --- | --- | --- | --- | --- | --- | --- |
| Safari | | | | | | |
| Chrome | | | | | | |
| TextEdit | | | | | | |
| Notes | | | | | | |
| Mail (message) | | | | | | |
| Mail (compose) | | | | | | |
| Pages | | | | | | |
| VS Code (editor) | | | | | | |
| VS Code (Markdown preview) | | | | | | |
| Terminal | | | | | | |
| Preview (PDF) | | | | | | |
| PDF in a browser | | | | | | |

### OCR

| Screen | Word boxes | Time per word | Recognition |
| --- | --- | --- | --- |
| A browser page | | | |
| A PDF | | | |
| VS Code editor | | | |

## From building the probe (2026-10-28)

- **TextEdit, run in the prototype:** plain ranges gave all 21 words' rectangles, exactly on the words (checked on a screenshot), at 0.04–0.06 ms a word; it doesn't offer text markers. `--follow` for 2 s: 20 polls, the longest 5.3 ms. OCR on the same window: every word's box exactly on it, 0.87 s to recognise the window, then 0.01 ms a word.
- **A first run right after TextEdit launched** outlined the words 466 pt left of where the text was drawn (the right height, the right spacing). A second run was exact. Most likely the new window moved after its rectangles were read. Watch for rectangles that go stale while a window settles; `--follow` shows whether the app reports the move.

## Recommendation for step 2

Written after the runs.
