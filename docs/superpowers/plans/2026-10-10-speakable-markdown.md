# Speakable Markdown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Speak Markdown sources well:
- syntax is silent
- headings, quotes, images and task states are announced
- link text is read without URLs
- list numbers are spoken
- tables are summarized

Highlights stay on the raw Markdown characters. Plain-text sources are unchanged.

**Architecture:**
- `toSpeakable(source, { format: "markdown" })` parses with `mdast-util-from-markdown` + GFM, which gives exact source offsets.
- It walks the tree in document order into the existing `SpeakableBuilder`:
  - text nodes go through `speakText` (escape- and entity-aware, then `scanProse`)
  - announcements are pieces mapped to their syntax
  - the source between handled parts follows the gap rule: whitespace kept, everything else silent
  - code nodes reuse `speakCodeBlock`
- `prepare.ts` picks the format from the file extension.

**Tech Stack:** TypeScript 7, Vitest 5, `tsx`, `mdast-util-from-markdown` 2, `micromark-extension-gfm` 3, `mdast-util-gfm` 3, `decode-named-character-reference` 1, `@types/mdast` 4.

**Spec:** `docs/superpowers/specs/2026-10-10-speakable-markdown-design.md`

**Conventions:**
- All paths below are relative to the git worktree root `/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment` (branch `feature/day3-timing-experiment`).
- Commit messages are exactly as given: **no `Co-Authored-By` or other trailer lines.**
- Every code block below was prototyped and passes these tests under the project's `tsconfig`. Full-file blocks replace the whole file. If a test fails, report it instead of changing expectations.

---

## File Map

All files are under `experiments/day3-timing/web/` unless noted.

| File | Change |
| --- | --- |
| `package.json`, `package-lock.json` | Adds the Markdown dependencies |
| `src/speakable/builder.ts` | No space between two verbatim runs (explicit rule) |
| `src/speakable/blocks.ts` | `CodeRegion.close` can be `null`; `languageTag` exported |
| `src/speakable/code.ts` | "End of code." only when `close` is set |
| `src/speakable/markdownText.ts` (new) | `speakText`, `decodeEntity`: escapes and entities |
| `src/speakable/markdown.ts` (new) | `speakMarkdown`: the tree walk and per-element rules |
| `src/speakable/build.ts` | `SourceFormat` and the `format` option |
| `scripts/prepare.ts` | Format from the file extension |
| `src/main.ts` | Compares trimmed speakable text with the speech text |
| `index.html` | Adds the `readme` dropdown option |
| `src/speakable/markdownText.test.ts`, `markdown.test.ts` (new) | Tests |
| `experiments/day3-timing/inputs/readme.md` (new) | The README sample |
| `experiments/day3-timing/FINDINGS.md` | Adds a "Markdown" section |

---

### Task 1: Dependencies and supporting changes (no behaviour change)

**Files:**
- Modify: `experiments/day3-timing/web/package.json`, `package-lock.json`
- Modify: `experiments/day3-timing/web/src/speakable/builder.ts` (full replacement)
- Modify: `experiments/day3-timing/web/src/speakable/blocks.ts` (full replacement)
- Modify: `experiments/day3-timing/web/src/speakable/code.ts` (full replacement)

- [ ] **Step 1: Snapshot the current output of all six samples**

Create `$TMPDIR/speakable-snapshot.ts`, outside the repo:

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { toSpeakable } from "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/web/src/speakable/build";

const inputs = "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/inputs/";
const out: Record<string, unknown> = {};
for (const name of ["hello", "messy", "long", "code", "complex", "blocks"]) {
  out[name] = toSpeakable(readFileSync(`${inputs}${name}.txt`, "utf8").trim());
}
writeFileSync(process.argv[2], JSON.stringify(out));
console.log("snapshot written");
```

Run: `cd experiments/day3-timing/web && npx tsx $TMPDIR/speakable-snapshot.ts $TMPDIR/before.json`
Expected: `snapshot written`.

- [ ] **Step 2: Install the dependencies**

Run:
```bash
cd experiments/day3-timing/web && npm install mdast-util-from-markdown@^2.1.0 micromark-extension-gfm@^3.0.0 mdast-util-gfm@^3.1.0 decode-named-character-reference@^1.3.0 && npm install -D @types/mdast@^4.0.4
```
Expected: `package.json` gains a `dependencies` block with the four packages, and `devDependencies` gains `@types/mdast`.

- [ ] **Step 3: Replace `builder.ts`**

`experiments/day3-timing/web/src/speakable/builder.ts`:

```ts
import type { Segment, SpeakableText } from "./types";

/** Verbatim text ending like this gets a space before a following piece ("x) foo"). */
const SPACE_BEFORE_PIECE = /[A-Za-z0-9)\]}]$/;
/** Verbatim text starting like this gets a space after a preceding piece ("discount (total"). */
const SPACE_AFTER_PIECE = /^[A-Za-z0-9(\[{]/;

/** Assembles speakable text and its segments, in source order. */
export class SpeakableBuilder {
  private readonly source: string;
  private readonly segments: Segment[] = [];
  private speakable = "";
  private lastKind: Segment["kind"] | null = null;

  constructor(source: string) {
    this.source = source;
  }

  /** Copy source[start, end) into the speakable text unchanged. Empty ranges are ignored. */
  addVerbatim(start: number, end: number): void {
    if (end > start) this.append("verbatim", this.source.slice(start, end), start, end);
  }

  /**
   * Speak `spoken` in place of source[start, end). `separate` forces a space before the piece
   * even after punctuation (used for "comment" after code like `foo();`).
   */
  addPiece(spoken: string, start: number, end: number, separate = false): void {
    this.append("piece", spoken, start, end, separate);
  }

  result(): SpeakableText {
    return { source: this.source, speakable: this.speakable, segments: this.segments };
  }

  private append(kind: Segment["kind"], text: string, sourceStart: number, sourceEnd: number, separate = false): void {
    // Separate pieces from each other, and from glued words or brackets, so each piece is its own
    // spoken word. Other punctuation stays attached ("json.", "`npm", "<my", "id>") so a spaced
    // "<" or ">" is never read aloud as "less than" / "greater than".
    const needsSpace =
      this.lastKind !== null &&
      !/\s$/.test(this.speakable) &&
      !/^\s/.test(text) &&
      (kind === "piece"
        ? separate || this.lastKind === "piece" || SPACE_BEFORE_PIECE.test(this.speakable)
        : this.lastKind === "piece" && SPACE_AFTER_PIECE.test(text));
    if (needsSpace) this.speakable += " ";
    this.segments.push({
      kind,
      sourceStart,
      sourceEnd,
      spokenStart: this.speakable.length,
      spokenEnd: this.speakable.length + text.length,
    });
    this.speakable += text;
    this.lastKind = kind;
  }
}
```

- [ ] **Step 4: Replace `blocks.ts`**

`experiments/day3-timing/web/src/speakable/blocks.ts`:

```ts
/** Text outside fenced code blocks. */
export interface ProseRegion {
  kind: "prose";
  start: number;
  /** Exclusive. */
  end: number;
}

/** A fenced code block, from its opening fence line through its closing fence line. */
export interface CodeRegion {
  kind: "code";
  start: number;
  /** Exclusive. */
  end: number;
  /** First word of the info string, lowercased; null when absent. */
  lang: string | null;
  /** The opening fence line, without its line break. */
  open: [number, number];
  /** Everything between the fence lines, including the line break after `open`. */
  body: [number, number];
  /** The closing fence line, without its line break; null when there is none (indented code). */
  close: [number, number] | null;
}

export type Region = ProseRegion | CodeRegion;

interface Line {
  start: number;
  /** Exclusive; excludes "\n" and a trailing "\r". */
  end: number;
  text: string;
}

const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/** First word of a fence's info string, lowercased, without braces or backticks ("{python}" → "python"). */
export function languageTag(info: string): string | null {
  const word = info.trim().split(/\s+/)[0].toLowerCase().replace(/[{}`]/g, "").replace(/^\./, "");
  return word || null;
}

function splitLines(source: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (;;) {
    const newline = source.indexOf("\n", start);
    const lineBreak = newline === -1 ? source.length : newline;
    const end = lineBreak > start && source[lineBreak - 1] === "\r" ? lineBreak - 1 : lineBreak;
    lines.push({ start, end, text: source.slice(start, end) });
    if (newline === -1) return lines;
    start = newline + 1;
  }
}

/** Index of the line that closes `fence`, searching from line `from`, or -1. */
function findClose(lines: Line[], from: number, fence: string): number {
  for (let j = from; j < lines.length; j++) {
    const close = CLOSE_FENCE.exec(lines[j].text);
    if (close && close[1][0] === fence[0] && close[1].length >= fence.length) return j;
  }
  return -1;
}

/**
 * Split `source` into prose and fenced code regions that tile it in order.
 * An unclosed fence is not a block: it stays prose.
 */
export function splitBlocks(source: string): Region[] {
  const regions: Region[] = [];
  const lines = splitLines(source);
  let proseStart = 0;

  for (let i = 0; i < lines.length; i++) {
    const open = OPEN_FENCE.exec(lines[i].text);
    if (!open) continue;
    const [, fence, info] = open;
    if (fence[0] === "`" && info.includes("`")) continue; // not a fence: inline code like ```x```
    const closeAt = findClose(lines, i + 1, fence);
    if (closeAt === -1) continue; // unclosed: stays prose

    const openLine = lines[i];
    const closeLine = lines[closeAt];
    if (openLine.start > proseStart) regions.push({ kind: "prose", start: proseStart, end: openLine.start });
    regions.push({
      kind: "code",
      start: openLine.start,
      end: closeLine.end,
      lang: languageTag(info),
      open: [openLine.start, openLine.end],
      body: [openLine.end, closeLine.start],
      close: [closeLine.start, closeLine.end],
    });
    proseStart = closeLine.end;
    i = closeAt;
  }

  if (source.length > proseStart) regions.push({ kind: "prose", start: proseStart, end: source.length });
  return regions;
}
```

- [ ] **Step 5: Replace `code.ts`**

`experiments/day3-timing/web/src/speakable/code.ts`:

```ts
import type { CodeRegion } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { speakPart } from "./lexicon";
import { scanProse } from "./scan";

/** Blocks with more non-blank lines than this are summarized instead of read. */
export const MAX_READ_LINES = 8;
/** Blocks with more non-whitespace characters than this (minified code, data) are summarized too. */
export const MAX_READ_CHARS = 600;

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  ts: "TypeScript", tsx: "TypeScript", typescript: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", javascript: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", python: "Python",
  sh: "Shell", bash: "Shell", zsh: "Shell", shell: "Shell", console: "Shell",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML",
  html: "H T M L", css: "C S S", sql: "S Q L",
  rust: "Rust", rs: "Rust", go: "Go", java: "Java", c: "C", cpp: "C plus plus", "c++": "C plus plus",
  ruby: "Ruby", rb: "Ruby", diff: "diff",
  cs: "C sharp", csharp: "C sharp", "c#": "C sharp", kotlin: "Kotlin", kt: "Kotlin", swift: "Swift",
  php: "P H P", md: "Markdown", markdown: "Markdown", xml: "X M L", dockerfile: "Dockerfile",
};

/** Which line-comment markers a language uses. */
export interface CommentMarkers {
  slash: boolean;
  hash: boolean;
}

const HASH_COMMENTS = new Set([
  "py", "python", "sh", "bash", "zsh", "shell", "console", "yaml", "yml", "toml", "rb", "ruby", "r",
  "perl", "make", "makefile", "dockerfile",
]);
const SLASH_COMMENTS = new Set([
  "ts", "tsx", "typescript", "js", "jsx", "javascript", "mjs", "cjs", "go", "rust", "rs", "java", "c",
  "cpp", "c++", "cs", "csharp", "c#", "swift", "kotlin", "kt", "php", "scss", "jsonc",
]);
const NO_COMMENTS = new Set(["css", "html", "xml", "json", "md", "markdown", "diff", "text", "txt", "plaintext"]);

/** Comment markers for a fence language; both when the language is unknown or missing. */
export function commentMarkers(lang: string | null): CommentMarkers {
  if (lang && HASH_COMMENTS.has(lang)) return { slash: false, hash: true };
  if (lang && SLASH_COMMENTS.has(lang)) return { slash: true, hash: false };
  if (lang && NO_COMMENTS.has(lang)) return { slash: false, hash: false };
  return { slash: true, hash: true };
}

/** Tags that mean "no particular language". */
const NO_LANGUAGE = new Set(["text", "txt", "plaintext"]);

/** Spoken name of a fence's language tag, or null when there is none. */
export function languageName(lang: string | null): string | null {
  if (!lang || NO_LANGUAGE.has(lang) || !/[a-z]/.test(lang)) return null;
  return LANGUAGE_NAMES[lang] ?? speakPart(lang);
}

/** "1 line", "12 lines". */
export function lineCount(n: number): string {
  return `${n} ${n === 1 ? "line" : "lines"}`;
}

/**
 * Where a comment starts in `line`, and its marker length, or null.
 * `//` (not after ":", so URLs survive) or `#` followed by a space, a tab, or the line end
 * (not after "$", so shell's `$#` survives), limited to the markers the language uses.
 */
export function findComment(
  line: string,
  markers: CommentMarkers = { slash: true, hash: true },
): { at: number; marker: number } | null {
  for (let i = 0; i < line.length; i++) {
    if (markers.slash && line.startsWith("//", i) && line[i - 1] !== ":") return { at: i, marker: 2 };
    const hashEnds = i + 1 === line.length || line[i + 1] === " " || line[i + 1] === "\t";
    if (markers.hash && line[i] === "#" && line[i - 1] !== "$" && hashEnds) return { at: i, marker: 1 };
  }
  return null;
}

/** Speak one non-blank code line, source[start, end): code part, then "comment:" and its text. */
function speakLine(
  builder: SpeakableBuilder,
  source: string,
  start: number,
  end: number,
  markers: CommentMarkers,
): void {
  const comment = findComment(source.slice(start, end), markers);
  if (!comment) {
    scanProse(builder, source, start, end);
    return;
  }
  const at = start + comment.at;
  scanProse(builder, source, start, at);
  builder.addPiece("comment:", at, at + comment.marker, at > start);
  scanProse(builder, source, at + comment.marker, end);
}

/** Read a short block line by line with an announcement, or summarize a long one. */
export function speakCodeBlock(builder: SpeakableBuilder, source: string, region: CodeRegion): void {
  const [bodyStart, bodyEnd] = region.body;
  const parts = source.slice(bodyStart, bodyEnd).split("\n");
  const nonBlank = parts.filter((part) => part.trim()).length;
  const visibleChars = source.slice(bodyStart, bodyEnd).replace(/\s/g, "").length;
  const name = languageName(region.lang);
  const label = name ? `${name} code` : "Code";

  if (nonBlank > MAX_READ_LINES || visibleChars > MAX_READ_CHARS) {
    builder.addPiece(`${label} block, ${lineCount(nonBlank)}, skipped.`, region.start, region.end);
    return;
  }

  const markers = commentMarkers(region.lang);
  builder.addPiece(`${label}.`, ...region.open);
  let pos = bodyStart;
  parts.forEach((part, index) => {
    const lineEnd = pos + part.length;
    const textEnd = part.endsWith("\r") ? lineEnd - 1 : lineEnd;
    if (part.trim()) speakLine(builder, source, pos, textEnd, markers);
    else builder.addVerbatim(pos, textEnd);
    builder.addVerbatim(textEnd, index < parts.length - 1 ? lineEnd + 1 : lineEnd); // "\r" and "\n"
    pos = lineEnd + 1;
  });
  if (region.close) builder.addPiece("End of code.", ...region.close);
}
```

- [ ] **Step 6: Verify that nothing changed**

Run:
```bash
cd experiments/day3-timing/web && npm test && npm run typecheck
npx tsx $TMPDIR/speakable-snapshot.ts $TMPDIR/after.json && cmp $TMPDIR/before.json $TMPDIR/after.json && echo IDENTICAL
```
Expected: 110 tests pass, typecheck is clean, and `IDENTICAL` is printed. Keep the snapshot files for Task 3.

- [ ] **Step 7: Commit**

```bash
git add experiments/day3-timing/web/package.json experiments/day3-timing/web/package-lock.json experiments/day3-timing/web/src/speakable/builder.ts experiments/day3-timing/web/src/speakable/blocks.ts experiments/day3-timing/web/src/speakable/code.ts
git commit -m "chore(day3): add markdown dependencies and prepare speakable modules"
```

---

### Task 2: Escapes and entities (`speakText`)

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/markdownText.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/markdownText.ts`

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/markdownText.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { SpeakableBuilder } from "./builder";
import { findViolation } from "./invariants";
import { toSourceRange } from "./map";
import { decodeEntity, speakText } from "./markdownText";

/** Speak the whole string as Markdown text. */
function speak(source: string) {
  const builder = new SpeakableBuilder(source);
  speakText(builder, source, 0, source.length);
  const st = builder.result();
  expect(findViolation(st)).toBeNull();
  return st;
}

describe("speakText", () => {
  it("reads plain text through the prose scanner", () => {
    expect(speak("see users.json now").speakable).toBe("see users dot json now");
  });

  it("silences the backslash of an escape and reads the character", () => {
    const st = speak("\\*not bold\\*");
    expect(st.speakable).toBe("*not bold*");
    expect(toSourceRange(st, 0, 1)).toEqual([1, 2]); // "*" highlights the escaped character
  });

  it("speaks entities as their decoded character", () => {
    const st = speak("AT&amp;T &copy; 2026 &#169; &#xA9;");
    expect(st.speakable).toBe("AT & T © 2026 © ©");
    const amp = st.speakable.indexOf("&");
    expect(toSourceRange(st, amp, amp + 1)).toEqual([2, 7]);
  });

  it("silences entities that decode to whitespace (known limitation: the words join)", () => {
    expect(speak("a&nbsp;b").speakable).toBe("ab");
  });

  it("leaves invalid entities and lone backslashes as text", () => {
    expect(speak("&notreal; and &#0; and a\\b").speakable).toBe("&notreal; and &#0; and a\\b");
  });

  it("reads a URL in a plain run", () => {
    expect(speak("visit https://voisynk.dev today").speakable).toBe("visit voisynk dot dev today");
  });
});

describe("decodeEntity", () => {
  it("decodes named, decimal and hex entities", () => {
    expect(decodeEntity("&amp;")).toBe("&");
    expect(decodeEntity("&#65;")).toBe("A");
    expect(decodeEntity("&#x41;")).toBe("A");
  });

  it("rejects unknown names and invalid code points", () => {
    expect(decodeEntity("&notreal;")).toBeNull();
    expect(decodeEntity("&#0;")).toBeNull();
    expect(decodeEntity("&#xD800;")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/markdownText.test.ts`
Expected: FAIL, because `./markdownText` cannot be resolved.

- [ ] **Step 3: Implement**

`experiments/day3-timing/web/src/speakable/markdownText.ts`:

```ts
import { decodeNamedCharacterReference } from "decode-named-character-reference";
import type { SpeakableBuilder } from "./builder";
import { scanProse } from "./scan";

/** Characters a backslash can escape in CommonMark (ASCII punctuation). */
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const ENTITY = /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/y;

/** Decode an entity like "&amp;", "&#169;" or "&#x1F600;", or null if it isn't a valid one. */
export function decodeEntity(entity: string): string | null {
  const body = entity.slice(1, -1);
  if (body.startsWith("#")) {
    const hex = body[1] === "x" || body[1] === "X";
    const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
    return String.fromCodePoint(code);
  }
  const named = decodeNamedCharacterReference(body);
  return named === false ? null : named;
}

/**
 * Speak Markdown text source[from, to), whose source can differ from its value:
 * a backslash escape's "\" is silent; an entity is spoken as its decoded character (silent when
 * that is whitespace); everything else is scanned as prose.
 */
export function speakText(builder: SpeakableBuilder, source: string, from: number, to: number): void {
  let runStart = from;
  const flush = (end: number) => {
    if (end > runStart) scanProse(builder, source, runStart, end);
  };

  let i = from;
  while (i < to) {
    if (source[i] === "\\" && i + 1 < to && ESCAPABLE.test(source[i + 1])) {
      flush(i);
      runStart = i + 1; // the escaped character is read as plain text
      i += 2;
      continue;
    }
    if (source[i] === "&") {
      ENTITY.lastIndex = i;
      const match = ENTITY.exec(source);
      const decoded = match && i + match[0].length <= to ? decodeEntity(match[0]) : null;
      if (match && decoded !== null) {
        flush(i);
        const end = i + match[0].length;
        if (decoded.trim()) builder.addPiece(decoded, i, end);
        runStart = i = end;
        continue;
      }
    }
    i++;
  }
  flush(to);
}
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/markdownText.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/markdownText.ts experiments/day3-timing/web/src/speakable/markdownText.test.ts
git commit -m "feat(day3): speak markdown text with escapes and entities"
```

---

### Task 3: The Markdown walk and the `format` option

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/markdown.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/markdown.ts`
- Modify: `experiments/day3-timing/web/src/speakable/build.ts` (full replacement)

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/markdown.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { findViolation } from "./invariants";
import { toSourceRange } from "./map";
import type { SpeakableText } from "./types";

const INPUTS = new URL("../../../inputs/", import.meta.url);
const input = (name: string) => readFileSync(new URL(name, INPUTS), "utf8").trim();

function md(source: string): SpeakableText {
  const st = toSpeakable(source, { format: "markdown" });
  expect(findViolation(st)).toBeNull();
  return st;
}
const speak = (source: string) => md(source).speakable;

/** Source text highlighted while the first occurrence of `word` is spoken. */
function highlighted(st: SpeakableText, word: string): string {
  const at = st.speakable.indexOf(word);
  const range = toSourceRange(st, at, at + word.length);
  return range ? st.source.slice(range[0], range[1]) : "";
}

describe("headings", () => {
  it("announces ATX headings and maps the announcement to the hashes", () => {
    const st = md("## Install now");
    expect(st.speakable).toBe("Heading: Install now");
    expect(highlighted(st, "Heading:")).toBe("##");
  });

  it("speaks a setext heading as one piece over its text", () => {
    const st = md("Install now\n---\n\nNext.");
    expect(st.speakable).toBe("Heading: Install now\n\n\nNext.");
    expect(highlighted(st, "Heading:")).toBe("Install now");
  });
});

describe("inline formatting and links", () => {
  it("silences emphasis markers", () => {
    expect(speak("Run **npm install** and _wait_ ~~now~~.")).toBe("Run N P M install and wait now.");
  });

  it("reads link text and silences the URL and title", () => {
    expect(speak('See [the docs](https://x.com "Docs") and [the FAQ][faq].\n\n[faq]: https://x.com/faq')).toBe(
      "See the docs  and the FAQ.\n\n ", // whitespace around silent syntax is kept
    );
  });

  it("reads bare URLs with the URL detector", () => {
    expect(speak("Visit https://voisynk.dev today.")).toBe("Visit voisynk dot dev today.");
  });

  it("reads inline code without backticks", () => {
    expect(speak("Run `npm test` first.")).toBe("Run N P M test first.");
  });

  it("announces images with their alt text", () => {
    const st = md("![build diagram](a.png) and ![](b.png)");
    expect(st.speakable).toBe("Image: build diagram and Image.");
    expect(highlighted(st, "Image:")).toBe("![");
  });
});

describe("lists", () => {
  it("silences bullet markers", () => {
    expect(speak("- one\n- two")).toBe(" one\n two");
  });

  it("speaks ordered list numbers from the list start", () => {
    const st = md("3. one\n4. two");
    expect(st.speakable).toBe("3. one\n4. two");
    expect(highlighted(st, "4.")).toBe("4.");
  });

  it("numbers items by position even when the source repeats 1.", () => {
    expect(speak("1. one\n1. two\n1. three")).toBe("1. one\n2. two\n3. three");
  });

  it("announces task states and maps them to the boxes", () => {
    const st = md("- [x] tests\n- [ ] docs");
    expect(st.speakable).toBe(" Done: tests\n To do: docs");
    expect(highlighted(st, "To do:")).toBe("[ ]");
  });
});

describe("blocks", () => {
  it("announces quotes and silences later markers", () => {
    const st = md("> first line\n> second line");
    expect(st.speakable).toBe("Quote: first line\n second line");
    expect(highlighted(st, "Quote:")).toBe(">");
  });

  it("silences horizontal rules and HTML tags but reads text between inline tags", () => {
    expect(speak("Above\n\n---\n\nPress <kbd>Esc</kbd> now.")).toBe("Above\n\n\n\nPress Esc now.");
  });

  it("speaks fenced code blocks like plain text mode", () => {
    expect(speak("Run:\n\n```sh\n# go\nnpm start\n```")).toBe(
      "Run:\n\nShell code.\ncomment: go\nN P M start\nEnd of code.",
    );
  });

  it("speaks indented code with an announcement and no closing", () => {
    const st = md("Example:\n\n    x = 1\n    y = 2");
    expect(st.speakable).toBe("Example:\n\nCode. x equals 1\n    y equals 2");
    expect(highlighted(st, "Code.")).toBe("    ");
  });

  it("summarizes tables over the whole table", () => {
    const source = "| A | B |\n|---|---|\n| 1 | 2 |";
    const st = md(source);
    expect(st.speakable).toBe("Table, 2 rows, skipped.");
    expect(highlighted(st, "Table")).toBe(source);
  });
});

describe("nesting and modes", () => {
  it("composes rules inside each other", () => {
    expect(speak("> - read [the **docs**](https://x.com)")).toBe("Quote:  read the docs");
  });

  it("leaves text mode unchanged by default", () => {
    expect(toSpeakable("# Not a heading").speakable).toBe("# Not a heading");
  });

  it("reads Markdown-free prose the same in both modes", () => {
    for (const name of ["hello.txt", "long.txt"]) {
      expect(speak(input(name))).toBe(toSpeakable(input(name)).speakable);
    }
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/markdown.test.ts`
Expected: FAIL. Most tests fail because `toSpeakable` ignores `format` and reads Markdown as plain text.

- [ ] **Step 3: Implement `markdown.ts`**

`experiments/day3-timing/web/src/speakable/markdown.ts`:

```ts
import type { Code, Nodes, Parents } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { type CodeRegion, languageTag } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { speakCodeBlock } from "./code";
import { speakText } from "./markdownText";

const start = (node: Nodes) => node.position?.start.offset ?? 0;
const end = (node: Nodes) => node.position?.end.offset ?? 0;

/** Plain text of a node: the concatenated values of its text-like descendants. */
function plainText(node: Nodes): string {
  if ("value" in node && (node.type === "text" || node.type === "inlineCode")) return node.value;
  if ("children" in node) return node.children.map((child) => plainText(child as Nodes)).join("");
  return "";
}

/** Offset just past the "]" that closes the "[" at `open`, honouring escapes and nesting. */
function closingBracket(source: string, open: number, limit: number): number {
  let depth = 0;
  for (let i = open; i < limit; i++) {
    if (source[i] === "\\") i++;
    else if (source[i] === "[") depth++;
    else if (source[i] === "]" && --depth === 0) return i;
  }
  return limit;
}

/** A Markdown code node as a CodeRegion: fenced (open/close fence lines) or indented (no fences). */
function codeRegion(source: string, node: Code): CodeRegion {
  const s = start(node);
  const e = end(node);
  const newline = source.indexOf("\n", s);
  const firstLineEnd = newline === -1 || newline > e ? e : newline;
  const firstLine = source.slice(s, firstLineEnd);
  const lang = languageTag(node.lang ?? "");

  const fence = /^ {0,3}(`{3,}|~{3,})/.exec(firstLine);
  if (!fence) {
    // Indented code: announce on the first line's indentation; there is no closing line.
    const indent = /^(?: {4}|\t)/.exec(firstLine)?.[0].length ?? 0;
    return { kind: "code", start: s, end: e, lang: null, open: [s, s + indent], body: [s + indent, e], close: null };
  }

  const openEnd = firstLine.endsWith("\r") ? firstLineEnd - 1 : firstLineEnd;
  const lastBreak = source.lastIndexOf("\n", e - 1);
  const lastLine = lastBreak >= firstLineEnd ? source.slice(lastBreak + 1, e) : "";
  const closing = new RegExp(`^ {0,3}${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}[ \\t]*\\r?$`);
  if (lastBreak >= firstLineEnd && closing.test(lastLine)) {
    return { kind: "code", start: s, end: e, lang, open: [s, openEnd], body: [openEnd, lastBreak + 1], close: [lastBreak + 1, e] };
  }
  // Unclosed fence: CommonMark runs it to the end of the document.
  return { kind: "code", start: s, end: e, lang, open: [s, openEnd], body: [openEnd, e], close: null };
}

/** Speak Markdown `source` into `builder`: syntax is silent, structure is announced. */
export function speakMarkdown(builder: SpeakableBuilder, source: string): void {
  const tree = fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  let cursor = 0;

  /** Source up to `to` that no rule claimed: whitespace is kept, everything else is silent. */
  const gap = (to: number) => {
    if (to <= cursor) return;
    for (const run of source.slice(cursor, to).matchAll(/\s+/g)) {
      builder.addVerbatim(cursor + run.index, cursor + run.index + run[0].length);
    }
    cursor = to;
  };
  const piece = (spoken: string, from: number, to: number) => {
    gap(from);
    builder.addPiece(spoken, from, to);
    cursor = to;
  };
  let quoteDepth = 0;
  const text = (from: number, to: number) => {
    gap(from);
    if (quoteDepth === 0) {
      speakText(builder, source, from, to);
      cursor = to;
      return;
    }
    // Inside a quote, a text node's later lines start with ">" markers that aren't part of its value.
    for (let lineStart = from; lineStart < to; ) {
      const newline = source.indexOf("\n", lineStart);
      const lineEnd = newline === -1 || newline >= to ? to : newline + 1;
      const prefix = lineStart === from ? 0 : /^[ \t]*(?:>[ \t]?)*/.exec(source.slice(lineStart, lineEnd))![0].length;
      gap(lineStart + prefix);
      speakText(builder, source, lineStart + prefix, lineEnd);
      cursor = lineStart = lineEnd;
    }
  };
  const children = (node: Parents) => {
    for (const child of node.children) visit(child as Nodes);
  };
  /** Ordered-list number of each list item, keyed by node. */
  const numbers = new Map<Nodes, number>();

  function visit(node: Nodes): void {
    const s = start(node);
    const e = end(node);
    switch (node.type) {
      case "text":
        text(s, e);
        return;
      case "heading": {
        const atx = /^ {0,3}(#{1,6})/.exec(source.slice(s, e));
        if (atx) {
          const hashes = s + atx[0].length - atx[1].length;
          piece("Heading:", hashes, hashes + atx[1].length);
          children(node);
        } else {
          // Setext: the underline follows the text, so speak the whole heading as one piece.
          const lineEnd = source.lastIndexOf("\n", e - 1);
          piece(`Heading: ${plainText(node).trim()}`, s, lineEnd > s ? lineEnd : e);
        }
        return;
      }
      case "list":
        if (node.ordered) node.children.forEach((item, index) => numbers.set(item, (node.start ?? 1) + index));
        children(node);
        return;
      case "listItem": {
        const number = numbers.get(node);
        const marker = /^\d{1,9}[.)]/.exec(source.slice(s, e));
        if (number !== undefined && marker) piece(`${number}.`, s, s + marker[0].length);
        if (node.checked !== null && node.checked !== undefined) {
          const box = source.indexOf("[", Math.max(cursor, s));
          piece(node.checked ? "Done:" : "To do:", box, box + 3);
        }
        children(node);
        return;
      }
      case "blockquote": {
        const mark = source.indexOf(">", s);
        piece("Quote:", mark, mark + 1);
        quoteDepth++;
        children(node);
        quoteDepth--;
        return;
      }
      case "image":
      case "imageReference": {
        const altEnd = closingBracket(source, s + 1, e);
        if (node.alt) {
          piece("Image:", s, s + 2);
          text(s + 2, altEnd);
        } else {
          piece("Image.", s, s + 2);
        }
        return;
      }
      case "inlineCode": {
        let a = s;
        let b = e;
        while (a < b && source[a] === "`") a++;
        while (b > a && source[b - 1] === "`") b--;
        text(a, b);
        return;
      }
      case "code": {
        gap(s);
        speakCodeBlock(builder, source, codeRegion(source, node));
        cursor = e;
        return;
      }
      case "table":
        piece(`Table, ${node.children.length} ${node.children.length === 1 ? "row" : "rows"}, skipped.`, s, e);
        return;
      case "html":
      case "thematicBreak":
      case "definition":
      case "footnoteReference":
      case "break":
        return; // silent; any whitespace inside is kept by the next gap
      default:
        if ("children" in node) children(node);
    }
  }

  visit(tree);
  gap(source.length);
}
```

- [ ] **Step 4: Replace `build.ts`**

`experiments/day3-timing/web/src/speakable/build.ts`:

```ts
import { splitBlocks } from "./blocks";
import { SpeakableBuilder } from "./builder";
import { speakCodeBlock } from "./code";
import { speakMarkdown } from "./markdown";
import { scanProse } from "./scan";
import type { Segment, SpeakableText } from "./types";

/** How the source should be read: plain text (with fenced code) or Markdown. */
export type SourceFormat = "text" | "markdown";

/** Rewrite `source` into speakable text, keeping a map back to it. */
export function toSpeakable(source: string, options: { format?: SourceFormat } = {}): SpeakableText {
  const builder = new SpeakableBuilder(source);
  if (options.format === "markdown") {
    speakMarkdown(builder, source);
    return builder.result();
  }
  for (const region of splitBlocks(source)) {
    if (region.kind === "prose") scanProse(builder, source, region.start, region.end);
    else speakCodeBlock(builder, source, region);
  }
  return builder.result();
}

/** A SpeakableText that speaks `text` exactly as written (no speakable step). */
export function identitySpeakable(text: string): SpeakableText {
  const segments: Segment[] = text
    ? [{ kind: "verbatim", sourceStart: 0, sourceEnd: text.length, spokenStart: 0, spokenEnd: text.length }]
    : [];
  return { source: text, speakable: text, segments };
}
```

- [ ] **Step 5: Run everything, and confirm text mode is unchanged**

Run:
```bash
cd experiments/day3-timing/web && npm test && npm run typecheck
npx tsx $TMPDIR/speakable-snapshot.ts $TMPDIR/after.json && cmp $TMPDIR/before.json $TMPDIR/after.json && echo IDENTICAL
```
Expected:
- 137 tests pass (110 + 8 + 19)
- typecheck is clean
- `IDENTICAL` is printed

Then delete `$TMPDIR/speakable-snapshot.ts`, `$TMPDIR/before.json` and `$TMPDIR/after.json`.

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/markdown.ts experiments/day3-timing/web/src/speakable/markdown.test.ts experiments/day3-timing/web/src/speakable/build.ts
git commit -m "feat(day3): speak markdown sources"
```

---

### Task 4: Wiring, the README sample, and the end-to-end check

**Files:**
- Modify: `experiments/day3-timing/web/scripts/prepare.ts` (full replacement)
- Modify: `experiments/day3-timing/web/src/main.ts` (full replacement)
- Modify: `experiments/day3-timing/web/index.html`
- Create: `experiments/day3-timing/inputs/readme.md`

- [ ] **Step 1: Replace `scripts/prepare.ts`**

`experiments/day3-timing/web/scripts/prepare.ts`:

```ts
/**
 * Build the speakable text for an input file.
 *
 * Usage (from experiments/day3-timing/web):
 *   npm run speakable -- ../inputs/code.txt
 *
 * Writes ../out/<name>.speakable.json (SpeakableText) and ../out/speakable/<name>.txt
 * (the text to synthesize: `uv run generate.py ../out/speakable/<name>.txt`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { toSpeakable } from "../src/speakable/build";
import { findViolation } from "../src/speakable/invariants";

const OUT_DIR = fileURLToPath(new URL("../../out/", import.meta.url));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [inputPath] = process.argv.slice(2);
if (!inputPath) fail("usage: npm run speakable -- <path-to-text-file>");
if (!existsSync(inputPath)) fail(`input file not found: ${inputPath}`);

const name = basename(inputPath, extname(inputPath));
const format = /\.(md|markdown)$/i.test(inputPath) ? "markdown" : "text";
const st = toSpeakable(readFileSync(inputPath, "utf8").trim(), { format });
const violation = findViolation(st);
if (violation) fail(`invalid speakable text for ${name}: ${violation}`);

mkdirSync(`${OUT_DIR}speakable`, { recursive: true });
writeFileSync(`${OUT_DIR}${name}.speakable.json`, JSON.stringify(st, null, 2));
writeFileSync(`${OUT_DIR}speakable/${name}.txt`, st.speakable);

const pieces = st.segments.filter((s) => s.kind === "piece").length;
console.log(st.speakable);
console.log(`\n${format}: ${st.segments.length - pieces} verbatim + ${pieces} piece segments → ${OUT_DIR}${name}.speakable.json`);
```

- [ ] **Step 2: Replace `src/main.ts`**

The only change is the trimmed comparison before `mapWords`.

`experiments/day3-timing/web/src/main.ts`:

```ts
import { mapWords } from "./align";
import { wordAt } from "./lookup";
import { identitySpeakable } from "./speakable/build";
import { toSourceWords } from "./speakable/map";
import type { SpeakableText } from "./speakable/types";
import type { MappedWord, SpeechResult } from "./types";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sampleSelect = el<HTMLSelectElement>("sample");
const playButton = el<HTMLButtonElement>("play");
const stopButton = el<HTMLButtonElement>("stop");
const speedSelect = el<HTMLSelectElement>("speed");
const showSpoken = el<HTMLInputElement>("show-spoken");
const errorBox = el<HTMLParagraphElement>("error");
const textBox = el<HTMLParagraphElement>("text");
const spokenBox = el<HTMLPreElement>("spoken");
const unmappedList = el<HTMLUListElement>("unmapped");
const audio = el<HTMLAudioElement>("audio");

/** Timed words with charStart/charEnd in *source* coordinates. */
let words: MappedWord[] = [];
/** Indices of words that matched the speakable text but have no source characters. */
let noSource = new Set<number>();
let spans = new Map<number, HTMLSpanElement>();
let current = -1;
let frame = 0;
let loadId = 0;

function showError(message: string): void {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

/** Render the source text with one span per distinct source range, and list unmapped words. */
function render(text: string): void {
  textBox.replaceChildren();
  unmappedList.replaceChildren();
  spans = new Map();
  current = -1;

  let pos = 0;
  let last: { end: number; span: HTMLSpanElement } | null = null;
  words.forEach((word, i) => {
    if (word.charStart < 0) return;
    if (last && word.charStart < last.end) {
      // Same source range as the previous word, e.g. spoken "N", "P", "M" all → "npm".
      if (word.charEnd > last.end) {
        last.span.textContent += text.slice(last.end, word.charEnd);
        last.end = word.charEnd;
        pos = word.charEnd;
      }
      spans.set(i, last.span);
      return;
    }
    textBox.append(text.slice(pos, word.charStart));
    const span = document.createElement("span");
    span.textContent = text.slice(word.charStart, word.charEnd);
    textBox.append(span);
    spans.set(i, span);
    last = { end: word.charEnd, span };
    pos = word.charEnd;
  });
  textBox.append(text.slice(pos));

  const unmapped = words.flatMap((w, i) => (w.charStart < 0 ? [{ ...w, noSource: noSource.has(i) }] : []));
  for (const w of unmapped) {
    const item = document.createElement("li");
    const reason = w.noSource ? " (no source)" : "";
    item.textContent = `"${w.text}" @ ${w.start.toFixed(2)}–${w.end.toFixed(2)}s${reason}`;
    unmappedList.append(item);
  }
  if (unmapped.length === 0) {
    const item = document.createElement("li");
    item.textContent = "none";
    unmappedList.append(item);
  }
  console.log(`${words.length} timed words, ${unmapped.length} unmapped`);
  if (unmapped.length) console.table(unmapped);
}

function highlight(index: number): void {
  if (index === current) return;
  spans.get(current)?.classList.remove("active");
  spans.get(index)?.classList.add("active");
  current = index;
}

function tick(): void {
  highlight(wordAt(words, audio.currentTime));
  frame = requestAnimationFrame(tick);
}

function stop(): void {
  audio.pause();
  audio.currentTime = 0;
  cancelAnimationFrame(frame);
  highlight(-1);
}

function applySpeed(): void {
  const rate = Number(speedSelect.value);
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}

async function fetchSpeech(name: string): Promise<SpeechResult> {
  const response = await fetch(`/${name}.json`);
  if (!response.ok) {
    throw new Error(`/${name}.json not found (HTTP ${response.status}). Run speech/generate.py first.`);
  }
  return (await response.json()) as SpeechResult;
}

/** The sample's speakable text, or null if it has none. Vite answers missing files with index.html. */
async function fetchSpeakable(name: string): Promise<SpeakableText | null> {
  const response = await fetch(`/${name}.speakable.json`);
  const isJson = response.headers.get("content-type")?.includes("json") ?? false;
  return response.ok && isJson ? ((await response.json()) as SpeakableText) : null;
}

async function load(name: string): Promise<void> {
  const id = ++loadId;
  stop();
  // Drop the previous sample's audio so Play can't play it while this one loads.
  audio.removeAttribute("src");
  audio.load();
  errorBox.hidden = true;
  words = [];
  noSource = new Set();
  spokenBox.textContent = "";
  render("");
  try {
    const [result, fetched] = await Promise.all([fetchSpeech(name), fetchSpeakable(name)]);
    if (id !== loadId) return; // a newer load started; let it win
    const st = fetched ?? identitySpeakable(result.text);
    // generate.py trims its input, so compare trimmed text; word offsets are unaffected.
    if (st.speakable.trim() !== result.text.trim()) {
      throw new Error(
        `${name}.json was not generated from ${name}.speakable.json. ` +
          `Run speech/generate.py on ../out/speakable/${name}.txt.`,
      );
    }
    const placed = toSourceWords(st, mapWords(st.speakable, result.words));
    words = placed.words;
    noSource = new Set(placed.noSource);
    render(st.source);
    spokenBox.textContent = st.speakable;
    audio.src = `/${result.audio}`;
    applySpeed();
  } catch (err) {
    if (id === loadId) showError(err instanceof Error ? err.message : String(err));
  }
}

audio.addEventListener("play", () => {
  playButton.textContent = "Pause";
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
});
function onStopped(): void {
  playButton.textContent = "Play";
  cancelAnimationFrame(frame);
}
audio.addEventListener("pause", onStopped);
audio.addEventListener("ended", onStopped);
audio.addEventListener("error", () => showError(`Could not load audio: ${audio.src}`));

playButton.addEventListener("click", () => {
  if (audio.paused) {
    audio.play().catch((err: unknown) => showError(`Playback failed: ${String(err)}`));
  } else {
    audio.pause();
  }
});
stopButton.addEventListener("click", stop);
speedSelect.addEventListener("change", applySpeed);
sampleSelect.addEventListener("change", () => void load(sampleSelect.value));
const applyShowSpoken = () => {
  spokenBox.hidden = !showSpoken.checked;
};
showSpoken.addEventListener("change", applyShowSpoken);

applyShowSpoken();
void load(sampleSelect.value);
```

- [ ] **Step 3: Add the dropdown option**

In `experiments/day3-timing/web/index.html`, directly after the line `        <option value="blocks">blocks</option>`, add:

```html
        <option value="readme">readme</option>
```

- [ ] **Step 4: Create the sample**

`experiments/day3-timing/inputs/readme.md` has the exact content below, ending with one newline. The outer `~~~~` fence is not part of the file.

~~~~text
# Voisynk

Voisynk reads text aloud and **highlights each word** as it is spoken. It runs *entirely offline*, so your documents never leave your machine.

![Voisynk reading a README](docs/screenshot.png)

## Getting started

1. Install the dependencies with `npm install`.
2. Copy `.env.example` to `.env`.
3. Start the app:

```sh
npm run dev
```

See the [installation guide][install] or the [FAQ](https://voisynk.dev/faq "Frequently asked questions") if you get stuck.

## Features

- Word-level highlighting
- Works with ~~cloud~~ local voices
- Reads code, file names like `users.json`, and URLs such as https://voisynk.dev

### Roadmap

- [x] Plain text and Markdown
- [x] Code blocks
- [ ] Tables
- [ ] PDF support

> **Note:** Voisynk is an experiment. Expect rough edges &amp; breaking changes.

---

| Shortcut | Action |
|----------|--------|
| Space | Play or pause |
| Esc | Stop |

Written with \*care\* by the Voisynk team &copy; 2026.

[install]: https://voisynk.dev/docs/install
~~~~

- [ ] **Step 5: Build the speakable text**

Run: `cd experiments/day3-timing/web && npm run speakable -- ../inputs/readme.md`
Expected: it prints the speakable text below. The last line starts with `markdown:` and reports the segment counts.

```text
Heading: Voisynk

Voisynk reads text aloud and highlights each word as it is spoken. It runs entirely offline, so your documents never leave your machine.

Image: Voisynk reading a read me

Heading: Getting started

1. Install the dependencies with N P M install.
2. Copy dot env dot example to dot env.
3. Start the app:

Shell code.
N P M run dev
End of code.

See the installation guide or the FAQ    if you get stuck.

Heading: Features

 Word-level highlighting
 Works with cloud local voices
 Reads code, file names like users dot json, and URLs such as voisynk dot dev

Heading: Roadmap

 Done: Plain text and Markdown
 Done: Code blocks
 To do: Tables
 To do: PDF support

Quote: Note: Voisynk is an experiment. Expect rough edges & breaking changes.



Table, 3 rows, skipped.

Written with *care* by the Voisynk team © 2026.

 
```

- [ ] **Step 6: Synthesize**

Run: `cd experiments/day3-timing/speech && uv run generate.py ../out/speakable/readme.txt`
Expected: it ends with `141 words, …s audio → …/out/readme.{wav,json}` (about 70s). Ignore the Hugging Face warning.

- [ ] **Step 7: Verify the mapping end to end**

Create `$TMPDIR/check-readme.ts`, outside the repo:

```ts
import { readFileSync } from "node:fs";
import { mapWords } from "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/web/src/align";
import { toSourceWords } from "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/web/src/speakable/map";

const out = "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/out/";
const st = JSON.parse(readFileSync(`${out}readme.speakable.json`, "utf8"));
const r = JSON.parse(readFileSync(`${out}readme.json`, "utf8"));
const placed = toSourceWords(st, mapWords(st.speakable, r.words));
const unmapped = placed.words.filter((w) => w.charStart < 0).length;
console.log({ sameText: r.text === st.speakable.trim(), words: placed.words.length, unmapped, noSource: placed.noSource.length });
```

Run: `cd experiments/day3-timing/web && npx tsx $TMPDIR/check-readme.ts`
Expected: `{ sameText: true, words: 141, unmapped: 0, noSource: 0 }`. Delete the script afterwards.

- [ ] **Step 8: Typecheck, test and smoke-test**

Run: `cd experiments/day3-timing/web && npm run typecheck && npm test`
Expected: clean, and 137 tests pass.

A Vite dev server may already be running on port 5173 (the user's). If so, use it and leave it running. Otherwise start `npx vite --port 5173 --strictPort` in the background from `experiments/day3-timing/web`, and stop it afterwards.

Run:
- `curl -s http://localhost:5173/ | grep -c 'value="readme"'` → expect `1`
- `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/readme.speakable.json` → expect `200`

- [ ] **Step 9: Commit**

```bash
git add experiments/day3-timing/web/scripts/prepare.ts experiments/day3-timing/web/src/main.ts experiments/day3-timing/web/index.html experiments/day3-timing/inputs/readme.md
git commit -m "feat(day3): add markdown README sample and format detection"
```

---

### Task 5: Listening check and findings (needs the user)

**Files:**
- Modify: `experiments/day3-timing/FINDINGS.md`

- [ ] **Step 1: The user listens**

Open `http://localhost:5173/`, choose `readme`, and tick "Show what's spoken". At 1×, confirm:
- "Heading:", "Image:", "Quote:", "Done:" and "To do:" are announced, and highlight their syntax (`##`, `![`, `>`, `[x]`).
- Link text is read without URLs, and `**`, `_`, `~~` and backticks are silent.
- List numbers are spoken ("1. … 2. … 3.").
- The table is summarized ("Table, 3 rows, skipped.") and the whole table highlights.
- The code block reads as "Shell code. … End of code.", and the highlight stays in sync.

- [ ] **Step 2: Add a "Markdown" section to `FINDINGS.md`**

Insert this section directly before `## 8. Changes to TECHNICAL_DECISION.md`, filled in with what the user reported:

```markdown
## 7c. Markdown

Spec: `docs/superpowers/specs/2026-10-10-speakable-markdown-design.md`. Sample: `readme` (`inputs/readme.md`, format detected from the extension).

- Words: 141 Kokoro words; unmapped: <n>; no-source: <n>
- Announcements (user): <what was heard>
- Links, emphasis and markers silent: <yes/no + notes>
- List numbers, tasks: <yes/no + notes>
- Table summary: <yes/no + notes>
- Still wrong: <list, or "none">
```

- [ ] **Step 3: Commit**

```bash
git add experiments/day3-timing/FINDINGS.md
git commit -m "docs(day3): record markdown findings"
```
