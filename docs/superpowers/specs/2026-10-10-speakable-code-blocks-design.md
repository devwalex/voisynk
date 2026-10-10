# Speakable Text: Code Blocks

> Status: Approved design
> Date: 2026-10-10
> Sub-project 2 of 5 of the speakable-text work. Builds on [speakable text (sub-project 1)](2026-10-08-speakable-text-design.md).

## Problem

Sub-project 1 reads technical *words* well. Multi-line code still has three problems:
- It's read like a paragraph, with no signal that code starts or stops.
- Long listings are unbearable to hear.
- Comments run straight into the code with nothing marking them.

## Scope

**In scope:**
- **fenced** code blocks (```` ``` ```` or `~~~`) in plain-text input
- an announcement and closing for short blocks
- line-by-line reading using the existing detectors
- comments spoken as "comment …"
- a summary for long blocks
- spoken language names

**Out of scope:**
- indented (4-space) and unmarked code detection
- string-literal awareness
- Markdown structure (sub-project 3)
- a setting for the line cutoff (sub-project 4)

## Decisions

| Decision | Choice |
| --- | --- |
| What counts as a code block | Fenced blocks only. No false positives on prose; unmarked code keeps sub-project 1 behaviour |
| Default behaviour | By size: **8 or fewer non-blank lines → read**, **more → summarize** |
| Approach | Split the source into prose and code regions first. Prose goes through the existing scan; code goes through a code-block speaker. Everything is still segments, so the mapping stays exact. |

**Terms:**
- **Prose:** all text outside fenced code blocks. It may contain technical words, which sub-project 1 handles.
- **Code region:** a fenced block from its opening fence through its closing fence.

## Regions

```ts
// src/speakable/blocks.ts
export type Region =
  | { kind: "prose"; start: number; end: number }
  | {
      kind: "code";
      start: number;            // = open[0]
      end: number;              // = close[1]
      lang: string | null;      // first word of the info string, lowercased; null if absent
      open: [number, number];   // opening fence line, without its newline
      body: [number, number];   // everything between the fence lines, including the line break after `open`
      close: [number, number];  // closing fence line, without its newline
    };

export function splitBlocks(source: string): Region[];
```

**Fence rules:**
- **Opening fence:** a line with up to 3 spaces of indentation, then 3 or more `` ` `` or 3 or more `~`, then an optional info string. The info string must not contain `` ` `` when the fence uses backticks.
- **Closing fence:** a later line with up to 3 spaces of indentation, then the **same** fence character, at least as many as the opening fence, then only whitespace.
- **Unclosed opening fence:** not a block. The fence line stays prose, and scanning continues on the next line. A stray ```` ``` ```` must never swallow the rest of the document.
- Lines indented by 4 or more spaces are never fences.
- **No nesting:** inside a block, every line up to the closing fence is code.

**Region invariants:**
- Regions are ordered, don't overlap, and tile the whole source with no gaps.
- The newline after a closing fence belongs to the next prose region. A source with no fences is exactly one prose region `[0, source.length)`; the empty source has no regions.

**Line count:** the number of non-blank lines in `body` (a blank line is empty or whitespace-only).

## Speaking a Code Block

```ts
// src/speakable/code.ts
export const MAX_READ_LINES = 8;
export function speakCodeBlock(builder: SpeakableBuilder, source: string, region: CodeRegion): void;
```

### Language names

`languageName(lang)`:

| Tags | Spoken |
| --- | --- |
| ts, tsx, typescript | TypeScript |
| js, jsx, javascript, mjs, cjs | JavaScript |
| py, python | Python |
| sh, bash, zsh, shell, console | Shell |
| json | JSON |
| yaml, yml | YAML |
| toml | TOML |
| html | H T M L |
| css | C S S |
| sql | S Q L |
| rust, rs | Rust |
| go | Go |
| java | Java |
| c | C |
| cpp, c++ | C plus plus |
| ruby, rb | Ruby |
| cs, csharp, c# | C sharp |
| kotlin, kt | Kotlin |
| swift | Swift |
| php | P H P |
| md, markdown | Markdown |
| xml | X M L |
| dockerfile | Dockerfile |
| diff | diff |
| text, txt, plaintext, or `null` | *(none)* |

- Any other tag is spoken via `speakPart(tag)`. A tag with no letters counts as no language.
- Tags are cleaned first: `{python}` → `python` (RMarkdown/Quarto style), and backticks are removed.
- The **label** is `"<Name> code"`, or `"Code"` when there is no name.

### Read mode (non-blank lines ≤ `MAX_READ_LINES` and non-whitespace characters ≤ `MAX_READ_CHARS` = 600)

| Part | Spoken | Mapped to |
| --- | --- | --- |
| Opening fence | `"<label>."`, e.g. "TypeScript code." | `open` range (one piece) |
| Newlines and blank lines | verbatim source characters (silent) | themselves |
| Each code line | the code part, scanned exactly like prose (`scanProse`), so detectors apply and brackets, semicolons and indentation stay verbatim | per word or piece |
| Comment marker | "comment:" (the colon makes Kokoro pause about 0.26 s more before the comment text), always preceded by a space when it follows code (`foo();// x` → "foo(); comment x") | the marker characters (one piece) |
| Comment text | scanned like prose | per word or piece |
| Closing fence | "End of code." | `close` range (one piece) |

**Comment markers depend on the language:**

| Languages | Markers |
| --- | --- |
| py, python, sh, bash, zsh, shell, console, yaml, yml, toml, rb, ruby, r, perl, make, makefile, dockerfile | `#` only |
| ts, tsx, js, jsx, mjs, cjs, go, rust, rs, java, c, cpp, c#, cs, csharp, swift, kotlin, kt, php, scss, jsonc | `//` only |
| css, html, xml, json, md, markdown, diff, text, txt, plaintext | none |
| anything else, or no language | both |

So Python's floor division `a // b` and shell's `${PATH//:/ }` aren't comments.

**Comment rule**, per line:
- The comment starts at the first allowed marker. That is `//`, or a `#` that is followed by a space or tab or ends the line and doesn't come right after `$` (shell's `$#`). It runs to the end of the line.
- So `#include`, `#!/bin/sh` and `a#b` are not comments.
- The code part before the comment is scanned first.
- Known limitation: a `//` or `# ` inside a string literal is taken as a comment.
- A `//` directly after `:` (as in `https://x.com`) is never a comment marker, so URLs in code stay URLs.

**Example:**

````text
```ts
// sum prices
const total = items.reduce((sum, x) => sum + x.price, 0);
```
````

→

```text
TypeScript code.
comment sum prices
const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);
End of code.
```

The exact spacing follows the builder's spacing rule.

### Summary mode (non-blank lines > `MAX_READ_LINES`, or more than `MAX_READ_CHARS` non-whitespace characters)

The character cutoff catches short but very wide blocks, such as a one-line minified bundle or a base64 blob. These are summarized as "JavaScript code block, 1 line, skipped."

- One piece: `"<label> block, <n> lines, skipped."`, e.g. "Python code block, 12 lines, skipped.", or "Code block, 12 lines, skipped." when there is no language.
- It is mapped to the **whole region** `[start, end)`, so the page highlights the entire block while the summary is spoken.
- Use the singular "1 line" when n = 1. That can't happen in summary mode with the default cutoff, but the wording helper supports it.

## Code Structure

| File | Change |
| --- | --- |
| `src/speakable/builder.ts` (new) | `SpeakableBuilder`: `addVerbatim(start, end)`, `addPiece(spoken, start, end)`, `result(): SpeakableText`. It owns the segment list and the **existing** spacing rule, moved unchanged from `build.ts`. |
| `src/speakable/scan.ts` (new) | `scanProse(builder, source, from, to)`: the existing detector loop, moved from `build.ts` and limited to `[from, to)`. Detectors see `to` as the end of the text, so a match is clipped there rather than rejected (a URL right before a comment marker stays whole). Text between matches goes to `addVerbatim`. It lives in its own file so `code.ts` can use it without a circular import. |
| `src/speakable/build.ts` | `toSpeakable(source)` runs `splitBlocks` and dispatches each region to `scanProse` or `speakCodeBlock`. `identitySpeakable` is unchanged. |
| `src/speakable/blocks.ts` (new) | `Region`, `splitBlocks` |
| `src/speakable/code.ts` (new) | `MAX_READ_LINES`, `languageName`, `speakCodeBlock`, comment splitting |

**Unchanged:**
- `detectors.ts`, `lexicon.ts`, `map.ts`, `invariants.ts`, `types.ts`
- `scripts/prepare.ts`
- the page (`main.ts`, `index.html`)
- `generate.py`

Detectors keep using the full source string. A word-start check at a region boundary looks at the real previous character.

## Testing (Vitest)

**`blocks.test.ts`:**
- text with no fences → one prose region; the empty string → `[]`
- a block with a language tag: exact `open`, `body` and `close` ranges, and `lang`
- `~~~` fences; a longer closing fence (```` ```` ```` closes ```` ``` ````); a shorter one does not
- a fence indented up to 3 spaces counts; 4 spaces is prose
- an unclosed fence → all prose
- two blocks with prose between them
- regions tile the source (no gaps, no overlaps) for every case

**`code.test.ts`**, through `toSpeakable` with exact `speakable` text:
- a short TypeScript block with a `//` comment (the example above)
- a shell block with a `# ` comment; `#include` and `#!/bin/sh` are not comments
- no language tag → "Code." … "End of code."
- an unknown tag uses `speakPart` (e.g. `zig` → "zig code.")
- blank lines inside a block are silent
- a long block (9+ non-blank lines) → the summary; its piece maps to the whole block
- language name table spot checks; "1 line" is singular
- `findViolation` is null for every case

**`build.test.ts`:**
- the existing tests are unchanged
- `toSpeakable` output for `hello`, `messy`, `long`, `code` and `complex` is identical before and after the refactor (none of them contain fences)

## Sample and Verification

`experiments/day3-timing/inputs/blocks.txt`: prose paragraphs around four blocks:
1. a short `ts` block with a `//` comment
2. a short `sh` block with a `# ` comment
3. a long `python` block of 12 non-blank lines (summarized)
4. a short block with no language tag

It is added to the page dropdown and run through the usual pipeline (`npm run speakable`, then `generate.py`). End-to-end check: every Kokoro word maps, with 0 unmapped and 0 no-source words.

## Success Criteria

1. All tests pass, and the five existing samples produce byte-identical speakable text.
2. You confirm by ear on `blocks`:
   - "TypeScript code." and "End of code." are spoken, and the fence lines highlight
   - lines pause between each other
   - comments are read as "comment …"
   - the Python block is summarized, and the whole block highlights during the summary
3. `FINDINGS.md` gets a "Code blocks" section with the results.
