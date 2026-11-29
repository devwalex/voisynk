# Try it marks the spoken word itself; the model line counts the voices offered

> Status: Built (plan docs/superpowers/plans/2026-11-29-try-it-highlight.md, decision log §39).

Launch list item 9. Reported on 2026-11-20 (UI pass check, item 6): a reading of setup's Try it sentence showed no highlight on the sentence, only in the full panel. The helper refuses Voisynk's own windows on purpose (`Session.swift`: "the text is in Voisynk itself"), so the highlight in the app can't show there. Option 1, the user's choice: setup marks the word on its sentence itself, and the panel shows as the bar, as for a reading in any app where the highlight works. Sketch: `.superpowers/brainstorm/69085-1795970194/content/try-it.html`.

## What the user sees

- Select the Try it sentence (all of it or part), press the shortcut: the blue selection goes, and the spoken word is marked on the sentence in the Highlight settings' style and colour, with the sentence band when it's on. The panel shows as the bar in the chosen corner.
- When the reading ends (or the panel closes), the marks go; the bar closes on its own as usual.
- Closing or finishing setup during a reading, or turning the highlight off, ends its marks, and the panel opens in full (as when an app's text goes away).
- With the highlight in the app off, nothing is marked and the full panel shows, as in any app.
- A selection in Voisynk that isn't in the sentence (the step's title, Settings' text), or a reading of Voisynk's own window with setup closed: the full panel, as today.

## How it works

The panel doesn't change: Voisynk treats the reading as a highlight session whose words go to setup instead of the helper.

1. **Voisynk (`lib.rs`, `read_selection`).** When the selection's app is Voisynk itself (`selection.pid` is its own process) and a session was made (`new_highlight`: the setting is on), the helper isn't started. If the setup window (`welcome`) is open, Voisynk sends it `try-reading` `{ session, text }` and remembers the session as setup's. Otherwise the panel gets `notPlaced` ("the text is in Voisynk itself") at once, as today.
2. **Setup (`TryStep`)** finds `text` in its sentence: `text` without the spaces and line breaks at its ends, the first place it occurs. It answers with a new command, `try_it_answer(session, found)`, which only the setup window may call.
3. **Voisynk** turns the answer into what the panel already understands: found → `placed` (way "setup's own marks") and then `onScreen`, so the bar stays; not found → `notPlaced` ("the text isn't Try it's sentence"), so the panel opens in full. Both are logged as the highlight's answers are today.
4. **The words.** `highlight_word` for setup's session goes to setup as `try-word` `{ session, word, sentence }` (spans in the copied text, as the helper gets them), and the session ending (`end_highlight`: the panel closed, a new reading) sends `try-end` `{ session }`.
5. **Setup marks the word.** On a found reading, it clears the page's selection so the blue doesn't mix with the mark. For each `try-word`, it shifts the spans by where the text sits in the sentence, trims them (`marks.ts` `trimmed`), measures them with a DOM range (one box per line), and lays `wordMark` and `sentenceMark` behind the text, as the panel does. A null word or sentence hides that mark; `try-end`, or a word for another session, clears or is ignored. The settings come from what setup already loads and hears change.

## The model line

Settings' Voice tab says "Natural-sounding English voices · 28 voices · 330 MB". 28 is Kokoro's English voices; Voisynk offers 6 (`adapters/speech/kokoro/voices.txt`, Kokoro's best-rated of each accent and gender). `MODELS` says 6, and a test counts the voices in `voices.txt` so the two can't drift apart.

## Not included

- ⌥-click on the sentence to read from a word: a one-sentence demo doesn't need it.
- Marks in Voisynk's other windows: nothing else there is read.
- Changing the helper: it keeps refusing Voisynk's own windows.

## Testing

- Rust: the answer → highlight states mapping (found: placed then onScreen; not found: notPlaced); a reading of Voisynk with setup closed is notPlaced as before.
- Desktop: finding the text in the sentence (all, part, with spaces at the ends, not there); shifting a word's span into the sentence; TryStep answering and clearing marks on `try-end` and for another session; the model line says 6 voices and matches `voices.txt`.
- On the Mac: Try it with each style (fill, underline, outline), the band on and off, part of the sentence, the title selected (full panel), the highlight in the app off (full panel, no marks), the bar in the chosen corner closing after the end; a reading in another app unchanged; the Voice tab's line.
