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

### Rules

| Node | Spoken | Mapped to |
| --- | --- | --- |
| `heading` (ATX `#…` or setext underline) | piece "Heading:", then the children | "Heading:" → the `#` run (ATX) or the underline line (setext) |
| `paragraph` | the children | — |
| `text` | `speakText` (see below) | words and pieces |
| `emphasis`, `strong`, `delete` | the children; markers silent (gap) | — |
| `link`, `linkReference` | the children (link text); URL, title and brackets are silent | — |
| GFM autolink literal (`https://x.com` as a link whose text equals its URL) | the children, so the URL detector reads "x dot com" | pieces |
| `definition` (`[1]: url`) | silent (not rendered) | none |
| `image`, `imageReference` | piece "Image:" then the alt text via `speakText`, or piece "Image." when there is no alt | "Image:" → the `![`; alt → the alt characters between `![` and the matching `]` |
| `list` / `listItem` (bullet) | the children; marker silent | — |
| `listItem` in an ordered list | piece `"<n>."` then the children, where `n = list.start + index` | the marker, e.g. `3.` |
| `listItem` with `checked !== null` | piece "Done:" (checked) or "To do:" (unchecked), then the children | the `[x]` or `[ ]` |
| `blockquote` | piece "Quote:", then the children; later `>` markers are silent | "Quote:" → the first `>` |
| `thematicBreak` | silent | none |
| `inlineCode` | `speakText` over the content between the backticks; backticks silent | words and pieces |
| `code` (fenced) | `speakCodeBlock` with a `CodeRegion` built from the node (`open` = first line, `close` = last line, `lang` = `node.lang`) | as in sub-project 2 |
| `code` (indented) | as sub-project 2 with no language: "Code." … "End of code.", or a summary | "Code." → the first line's 4-space indent; "End of code." → the last line's indent |
| `break` (hard line break) | the newline is copied verbatim (gap rule); a trailing `\` is silent | — |
| `html` | silent; text between inline tags is a separate `text` node and is read | none |
| `table` | piece `"Table, <n> rows, skipped."`, where n counts the header row | the whole table |
| `footnoteReference` | silent | none |
| `footnoteDefinition` | the children (read as a paragraph) | — |

**Notes:**
- Announcements end with ":" so Kokoro pauses before the content, as with "comment:".
- Fenced code inside Markdown: `node.lang` is used as the language. If the info string is like `{python}`, it goes through the same cleanup as sub-project 2.
- Detectors (URLs, file names, operators, constants …) apply to all text read by `speakText`.

## Escapes and Entities (`src/speakable/markdownText.ts`)

`speakText(builder, source, from, to)` speaks a range of Markdown text whose source may differ from its value. It splits `[from, to)` into runs:

- **Escape** — `\` followed by an ASCII punctuation character: the `\` is silent, and the punctuation character goes into the surrounding plain run (copied verbatim). `\*` is spoken "*".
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
