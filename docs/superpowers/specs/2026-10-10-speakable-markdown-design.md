# Speakable Text: Markdown

> Status: Approved design
> Date: 2026-10-10
> Sub-project 3 of the speakable-text work. Builds on [sub-project 1](2026-10-08-speakable-text-design.md) (technical words) and [sub-project 2](2026-10-10-speakable-code-blocks-design.md) (code blocks).

## Problem

Markdown sources (READMEs, docs, chat exports) are full of syntax that should not be spoken:
- `**`, `_` and `~~`
- `[text](url)`
- `- ` and `> `
- `---`

They also contain structure that *should* be spoken: headings, quotes, images and task states.

## Decisions

| Decision | Choice |
| --- | --- |
| Display | **Speech only.** The page keeps showing the raw source, and highlights land on the raw characters. A rendered reader view is a separate, later project. |
| Elements in scope | Headings, emphasis, links (inline, reference and auto), images, bullet, numbered and task lists, blockquotes, horizontal rules, escapes and entities, inline and fenced/indented code |
| Out of scope | Reading tables (next sub-project; for now they are summarized), footnotes (definitions are read as plain paragraphs), HTML blocks, front matter |
| When Markdown applies | **Only when the source is marked as Markdown.** The caller passes `format`, and `prepare.ts` derives it from the extension (`.md`, `.markdown`). Plain text keeps its current behaviour. |
| Approach | A real CommonMark + GFM parser with source positions (`mdast-util-from-markdown`, `micromark-extension-gfm`, `mdast-util-gfm`), walked in document order into the existing `SpeakableBuilder` |

## API

```ts
// src/speakable/build.ts
export type SourceFormat = "text" | "markdown";
export function toSpeakable(source: string, options?: { format?: SourceFormat }): SpeakableText;
```

- `format` defaults to `"text"`, which is exactly the current behaviour (prose scanning plus fenced code blocks). All six existing samples are byte-identical.
- `"markdown"` calls `speakMarkdown(builder, source)` from `markdown.ts`.

`scripts/prepare.ts`: `format = /\.(md|markdown)$/i.test(inputPath) ? "markdown" : "text"`. It prints the format it used.

## Markdown Walk (`src/speakable/markdown.ts`)

1. Parse: `fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })`.
2. Walk the tree in document order with a **cursor** (a source offset). Every node is handled by a rule (below), and the rules emit into the builder in increasing source order.
3. **Gap rule:** before handling a child at offset `s`, the source from the cursor to `s` is a *gap*.
   - Runs of whitespace in a gap → `addVerbatim`, so newlines and paragraph breaks survive and Kokoro pauses there.
   - Every other character in a gap is **silent**: it belongs to no segment, so it is never spoken or highlighted.
   - The same applies after the last child, up to the node's end.
   - Silent syntax is never whitespace, so `findViolation` invariant 5 still holds.
4. **Unknown node types** are walked as containers (children are handled, gaps follow the gap rule). Their text is still read and their syntax is silent.
5. **Quote prefixes:** inside a blockquote, a text node's later lines start with `>` markers in the source that aren't in its value. Each line's leading `[ \t]*(>[ \t]?)*` goes through the gap rule: the `>` is silent and the whitespace is kept.
6. **Whitespace is always kept, even inside silent syntax.** For example, the space in `[faq]: https://x` or between a URL and its title. This can leave extra spaces, or leading or trailing whitespace in the speakable text. Kokoro ignores both.
   - `generate.py` trims its input, so the page compares `speakable.trim()` with the speech text's `trim()`.
   - Trimming only removes whitespace at the ends, so word offsets are unaffected.

### Rules

| Node | Spoken | Mapped to |
| --- | --- | --- |
| `heading`, ATX (`## Install`) | piece "Heading:", then the children | "Heading:" → the `#` run |
| `heading`, setext (text, then a `---`/`===` underline) | one piece `"Heading: <plain text>"` over the heading text; the underline is silent | the heading text. The underline comes *after* the text, so "Heading:" can't map to it and still be spoken first; setext headings are rare, so word-level highlighting isn't needed there |
| `paragraph` | the children | — |
| `text` | `speakText` (see below) | words and pieces |
| `emphasis`, `strong`, `delete` | the children; markers silent (gap) | — |
| `link`, `linkReference` | the children (link text); URL, title and brackets are silent | — |
| GFM autolink literal (`https://x.com` as a link whose text equals its URL) | the children, so the URL detector reads "x dot com" | pieces |
| `definition` (`[1]: url`) | silent (not rendered) | none |
| `image`, `imageReference` | piece "Image:" then the alt text (its `*`, `_`, `~` and backtick markers silent), or piece "Image." when there is no alt | "Image:" → the `![`; alt → the alt characters between `![` and the matching `]` |
| `list` / `listItem` (bullet) | the children; marker silent | — |
| `listItem` in an ordered list | piece `"<n>."` then the children, where `n = list.start + index` | the marker, e.g. `3.` |
| `listItem` with `checked !== null` | piece "Done:" (checked) or "To do:" (unchecked), then the children | the `[x]` or `[ ]` |
| `blockquote` | piece "Quote:", then the children; later `>` markers are silent | "Quote:" → the first `>` |
| GitHub alert (`> [!NOTE]`, TIP, IMPORTANT, WARNING, CAUTION) | piece "Note:" (etc.) **instead of** "Quote:" | the `[!NOTE]` marker |
| `thematicBreak` | silent | none |
| `inlineCode` | `scanProse` over the content between the backticks (**literal**: escapes and entities aren't decoded, as in CommonMark); backticks silent | words and pieces |
| `code` (fenced) | `speakCodeBlock` with a `CodeRegion` built from the node (`open` = first line, `close` = last line, `lang` = `node.lang`). Inside a quote, each line's `>` prefix is silent (`speakCodeBlock`'s `linePrefix`). The closing fence is recognised after stripping a container prefix, so code in quotes and deeply indented list items still closes. | as in sub-project 2 |
| `code` (indented) | as sub-project 2 with no language: "Code." then the lines, **with no closing** (there's no closing line after the content to map "End of code." to); or a summary | "Code." → the first line's 4-space indent |
| `code` (unclosed fence) | read with an announcement and no closing (CommonMark runs it to the end of the document) | "<Lang> code." → the opening fence line |
| `break` (hard line break) | the newline is copied verbatim (gap rule); a trailing `\` is silent | — |
| `html` | tags and comments are silent. Text between tags inside an HTML node is read (`<h1 align="center">My Project</h1>` → "My Project"); text between inline tags is a separate `text` node and is read too. After break-like tags (`br`, `p`, `div`, `li`, headings, `details`, `summary`, …) the next word is separated. | text → itself |
| `table` | piece `"Table, <n> rows, skipped."`, where n counts the header row | the whole table |
| `footnoteReference` | silent | none |
| `footnoteDefinition` | the children (read as a paragraph) | — |

**Notes:**
- **Front matter:** a `---` YAML block at the very start is blanked to spaces before parsing. Offsets are unchanged, so the gap rule silences it (whitespace kept).
- **Glued words:** a link or image immediately followed by a letter, digit, `[` or `!` asks the builder to separate the next word (`[one](a)[two](b)` → "one two"). `SpeakableBuilder.separateNext()` forces a single inserted space before the next segment.
- Announcements end with ":" so Kokoro pauses before the content, as with "comment:".
- Fenced code inside Markdown: `node.lang` is used as the language. If the info string is like `{python}`, it goes through the same cleanup as sub-project 2.
- Detectors (URLs, file names, operators, constants …) apply to all text read by `speakText`.

## Supporting Changes

- **`SpeakableBuilder` performance:** spacing decisions look at the last appended character, kept in a field, instead of testing the whole growing speakable string. This made building linear: 20,000 lines went from more than 100 s to about 0.1–0.3 s.

- **`SpeakableBuilder`:** two verbatim runs in a row are now explicitly *not* separated by a space. The old rule only expected verbatim text after a piece. Text mode never produces verbatim-after-verbatim with non-whitespace, so all six samples stay byte-identical.
- **`CodeRegion.close`** becomes `[number, number] | null`. `speakCodeBlock` says "End of code." only when it is set. `splitBlocks` always sets it.
- **`languageTag`** in `blocks.ts` is exported, so `markdown.ts` cleans `node.lang` the same way.
- **Page (`main.ts`):** the speakable-versus-speech check compares trimmed text (see walk step 6). This is the only page change.
- **Dependencies:**
  - `mdast-util-from-markdown`, `micromark-extension-gfm`, `mdast-util-gfm` and `decode-named-character-reference`
  - dev: `@types/mdast`

## Escapes and Entities (`src/speakable/markdownText.ts`)

`speakText(builder, source, from, to)` speaks a range of Markdown text whose source may differ from its value. It splits `[from, to)` into runs:

- **Escape** — `\` followed by an ASCII punctuation character: the `\` is silent.
  - If the escaped character is an emphasis or code marker (`*`, `_`, `~`, backtick), it is silent too. These are decoration when read aloud: `\*care\*` is spoken "care", not "asterisk care asterisk". This was changed after listening.
  - Any other escaped character goes into the surrounding plain run (copied verbatim): `\#1` is spoken "#1".
- **Entity** — `&name;`, `&#123;` or `&#x1F600;`, when it decodes to a valid character. It becomes a piece with the decoded text, mapped to the whole entity (`&amp;` → "&").
  - An entity that decodes to whitespace (`&nbsp;`) is silent. This is a known limitation.
  - Decoding uses `decode-named-character-reference` (a micromark dependency) for named entities and `String.fromCodePoint` for numeric ones.
- **Plain run** — everything else goes to `scanProse`.

## Error Handling

- The parser never throws, because every string is valid Markdown.
- `prepare.ts` runs `findViolation` and fails loudly on a violation before synthesis, as now.

## Testing (Vitest)

**`markdown.test.ts`:**
- Exact speakable text for each row of the rules table.
- Mapping checks:
  - "Heading:" → `##`
  - "Quote:" → `>`
  - "To do:" → `[ ]`
  - "3." → `3.`
  - "Image:" → `![`
- A table summary maps to the whole table.
- Nesting: a quote containing a list containing a link with bold text.
- Mode switch:
  - `toSpeakable(x)` is byte-identical to before for all six samples.
  - `toSpeakable(x, { format: "markdown" })` on prose with no Markdown syntax equals text mode.
- `findViolation` is null for every case.

**`markdownText.test.ts`:**
- escapes; named, decimal and hex entities; `&nbsp;`
- an invalid entity (`&notreal;`) stays verbatim text
- a URL in a plain run

## Sample and Verification

`experiments/day3-timing/inputs/readme.md`: a realistic README with:
- headings, **bold** and *italic*, inline and reference links, an image
- bullet, numbered and task lists, a blockquote, a rule
- a fenced code block, inline code, an escape, an entity
- a small table

It is added to the page dropdown and run through the usual pipeline. End-to-end check: 0 unmapped and 0 no-source words.

The page fetches `/<name>.json` by sample name, so the `.md` extension doesn't matter there. `prepare.ts` writes `out/readme.speakable.json` and `out/speakable/readme.txt` from `readme.md`.

## Success Criteria

1. All tests pass, and the six existing samples are byte-identical in text mode.
2. You confirm by ear on `readme`:
   - headings, quotes, images and tasks are announced
   - link text is read without URLs
   - list numbers are spoken
   - the table is summarized
   - the highlight stays in sync and lands on the raw Markdown
3. `FINDINGS.md` gets a "Markdown" section.
