# Speakable Code Blocks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Speak fenced code blocks well. Short blocks (8 non-blank lines or fewer) are announced ("TypeScript code."), read line by line with comments as "comment …", and closed ("End of code."). Longer blocks are summarized ("Python code block, 12 lines, skipped."). The source mapping stays exact.

**Architecture:**
- `splitBlocks` cuts the source into prose and fenced code regions.
- Prose regions go through the existing detector scan (`scanProse`, moved into its own file).
- Code regions go through `speakCodeBlock`, which emits announcement and closing pieces mapped to the fence lines, scans each code line like prose, and turns comment markers into "comment" pieces. Long blocks become one summary piece mapped to the whole block.
- A new `SpeakableBuilder` owns segment assembly and the spacing rule, moved unchanged from `build.ts`.

**Tech Stack:** TypeScript 7, Vitest 5, `tsx`. The page, `map.ts`, `prepare.ts` and `generate.py` are unchanged.

**Spec:** `docs/superpowers/specs/2026-10-10-speakable-code-blocks-design.md`

**Conventions:**
- All paths below are relative to the git worktree root `/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment` (branch `feature/day3-timing-experiment`).
- Commit messages are exactly as given: **no `Co-Authored-By` or other trailer lines.**
- Every code block below was prototyped and passes these tests under the project's `tsconfig`. If a test fails, report it instead of changing expectations.

---

## File Map

All files are under `experiments/day3-timing/web/src/speakable/` unless noted.

| File | Responsibility |
| --- | --- |
| `builder.ts` (new) | `SpeakableBuilder`: `addVerbatim`, `addPiece`, `result`; owns segments and the spacing rule |
| `scan.ts` (new) | `scanProse(builder, source, from, to)`: the detector loop, moved from `build.ts` |
| `build.ts` (modified twice) | `toSpeakable`: Task 1 scans the whole source; Task 3 dispatches regions. `identitySpeakable` unchanged |
| `blocks.ts` (new) | `Region` types and `splitBlocks(source)` |
| `code.ts` (new) | `MAX_READ_LINES`, `languageName`, `lineCount`, `findComment`, `speakCodeBlock` |
| `blocks.test.ts`, `code.test.ts` (new) | Tests |
| `experiments/day3-timing/inputs/blocks.txt` (new) | Sample with four code blocks |
| `experiments/day3-timing/web/index.html` (modified) | Adds the `blocks` dropdown option |
| `experiments/day3-timing/FINDINGS.md` (modified) | Adds a "Code blocks" section |

---

### Task 1: Extract `SpeakableBuilder` and `scanProse` (no behaviour change)

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/builder.ts`
- Create: `experiments/day3-timing/web/src/speakable/scan.ts`
- Modify: `experiments/day3-timing/web/src/speakable/build.ts` (full replacement)

This is a pure refactor. The existing 80 tests must keep passing, **and** the speakable output for all five samples must be byte-identical. A snapshot taken before the change proves it.

- [ ] **Step 1: Snapshot the current output**

Create `$TMPDIR/speakable-snapshot.ts`, outside the repo:

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { toSpeakable } from "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/web/src/speakable/build";

const inputs = "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/inputs/";
const out: Record<string, unknown> = {};
for (const name of ["hello", "messy", "long", "code", "complex"]) {
  out[name] = toSpeakable(readFileSync(`${inputs}${name}.txt`, "utf8").trim());
}
writeFileSync(process.argv[2], JSON.stringify(out));
console.log("snapshot written");
```

Run: `cd experiments/day3-timing/web && npx tsx $TMPDIR/speakable-snapshot.ts $TMPDIR/before.json`
Expected: `snapshot written`.

- [ ] **Step 2: Create `builder.ts`**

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

  /** Speak `spoken` in place of source[start, end). */
  addPiece(spoken: string, start: number, end: number): void {
    this.append("piece", spoken, start, end);
  }

  result(): SpeakableText {
    return { source: this.source, speakable: this.speakable, segments: this.segments };
  }

  private append(kind: Segment["kind"], text: string, sourceStart: number, sourceEnd: number): void {
    // Separate pieces from each other, and from glued words or brackets, so each piece is its own
    // spoken word. Other punctuation stays attached ("json.", "`npm", "<my", "id>") so a spaced
    // "<" or ">" is never read aloud as "less than" / "greater than".
    const needsSpace =
      this.lastKind !== null &&
      !/\s$/.test(this.speakable) &&
      !/^\s/.test(text) &&
      (kind === "piece"
        ? this.lastKind === "piece" || SPACE_BEFORE_PIECE.test(this.speakable)
        : SPACE_AFTER_PIECE.test(text));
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

- [ ] **Step 3: Create `scan.ts`**

`experiments/day3-timing/web/src/speakable/scan.ts`:

```ts
import type { SpeakableBuilder } from "./builder";
import { DETECTORS } from "./detectors";
import type { Piece } from "./types";

const WORD_CHAR = /[A-Za-z0-9_]/;

/** Detectors only start where the previous character is not part of a word. */
function isWordStart(source: string, i: number): boolean {
  return i === 0 || !WORD_CHAR.test(source[i - 1]);
}

/** First detector that matches at `i` and returns pieces. */
function detect(source: string, i: number): { end: number; pieces: Piece[] } | null {
  for (const detector of DETECTORS) {
    detector.pattern.lastIndex = i;
    const match = detector.pattern.exec(source);
    if (!match) continue;
    const pieces = detector.split(match[0], i);
    if (pieces.length > 0) return { end: i + match[0].length, pieces };
  }
  return null;
}

/**
 * Speak source[from, to) as prose: technical words become pieces, everything else is copied
 * verbatim. Matches never extend past `to`.
 */
export function scanProse(builder: SpeakableBuilder, source: string, from: number, to: number): void {
  let verbatimStart = from;
  let i = from;
  while (i < to) {
    const found = isWordStart(source, i) ? detect(source, i) : null;
    if (!found || found.end > to) {
      i++;
      continue;
    }
    builder.addVerbatim(verbatimStart, i);
    for (const piece of found.pieces) builder.addPiece(piece.spoken, piece.sourceStart, piece.sourceEnd);
    i = found.end;
    verbatimStart = i;
  }
  builder.addVerbatim(verbatimStart, to);
}
```

- [ ] **Step 4: Replace `build.ts`**

`experiments/day3-timing/web/src/speakable/build.ts`:

```ts
import { SpeakableBuilder } from "./builder";
import { scanProse } from "./scan";
import type { Segment, SpeakableText } from "./types";

/** Rewrite technical words in `source` into speakable text, keeping a map back to the source. */
export function toSpeakable(source: string): SpeakableText {
  const builder = new SpeakableBuilder(source);
  scanProse(builder, source, 0, source.length);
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

- [ ] **Step 5: Verify that nothing changed**

Run:
```bash
cd experiments/day3-timing/web && npm test && npm run typecheck
npx tsx $TMPDIR/speakable-snapshot.ts $TMPDIR/after.json && cmp $TMPDIR/before.json $TMPDIR/after.json && echo IDENTICAL
```
Expected: 80 tests pass, typecheck is clean, and `IDENTICAL` is printed. Keep the snapshot script for Task 3.

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/builder.ts experiments/day3-timing/web/src/speakable/scan.ts experiments/day3-timing/web/src/speakable/build.ts
git commit -m "refactor(day3): extract SpeakableBuilder and scanProse"
```

---

### Task 2: `splitBlocks`

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/blocks.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/blocks.ts`

**Rules:**
- **Opening fence:** up to 3 spaces of indentation, then 3+ `` ` `` or 3+ `~`, then an optional info string. With backticks, the info string must not contain a backtick.
- **Closing fence:** a later line with the same character, at least as many, and only whitespace after.
- **Unclosed fence:** stays prose.
- **Language:** the first word of the info string, lowercased, or `null`.
- **Ranges:** `open` and `close` are the fence lines without their line breaks, and `body` is everything between them. Regions tile the source.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/blocks.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { splitBlocks, type Region } from "./blocks";

/** Regions must cover the whole source in order, with no gaps or overlaps. */
function expectTiles(source: string, regions: Region[]) {
  let pos = 0;
  for (const region of regions) {
    expect(region.start).toBe(pos);
    expect(region.end).toBeGreaterThan(region.start);
    pos = region.end;
  }
  expect(pos).toBe(source.length);
}

const kinds = (source: string) => splitBlocks(source).map((r) => r.kind);

describe("splitBlocks", () => {
  it("returns one prose region for text without fences, and none for empty text", () => {
    expect(splitBlocks("Just prose.\nMore prose.")).toEqual([{ kind: "prose", start: 0, end: 23 }]);
    expect(splitBlocks("")).toEqual([]);
  });

  it("finds a fenced block with its language and fence ranges", () => {
    const source = "Intro:\n```ts\nconst a = 1;\n```\nOutro.";
    const regions = splitBlocks(source);
    expect(regions).toEqual([
      { kind: "prose", start: 0, end: 7 },
      { kind: "code", start: 7, end: 29, lang: "ts", open: [7, 12], body: [12, 26], close: [26, 29] },
      { kind: "prose", start: 29, end: 36 },
    ]);
    expectTiles(source, regions);
    expect(source.slice(7, 12)).toBe("```ts");
    expect(source.slice(26, 29)).toBe("```");
  });

  it("reads the language from the first word of the info string, lowercased", () => {
    const [block] = splitBlocks("```Python title=x\npass\n```");
    expect(block).toMatchObject({ kind: "code", lang: "python" });
    const [plain] = splitBlocks("```\npass\n```");
    expect(plain).toMatchObject({ kind: "code", lang: null });
  });

  it("supports ~~~ fences and longer closing fences, but not shorter ones", () => {
    expect(kinds("~~~\ncode\n~~~")).toEqual(["code"]);
    expect(kinds("```\ncode\n`````")).toEqual(["code"]);
    expect(kinds("````\ncode\n```\nmore\n````")).toEqual(["code"]);
    expect(kinds("```\ncode\n~~~")).toEqual(["prose"]);
  });

  it("allows up to 3 spaces of indentation on fences, not 4", () => {
    expect(kinds("   ```\ncode\n   ```")).toEqual(["code"]);
    expect(kinds("    ```\ncode\n    ```")).toEqual(["prose"]);
  });

  it("leaves an unclosed fence as prose", () => {
    const source = "Before\n```ts\nconst a = 1;\nAfter";
    expect(splitBlocks(source)).toEqual([{ kind: "prose", start: 0, end: source.length }]);
  });

  it("does not treat inline triple backticks as a fence", () => {
    expect(kinds("```not a fence```\nprose")).toEqual(["prose"]);
  });

  it("finds two blocks with prose between them", () => {
    const source = "A\n```\nx\n```\nB\n```py\ny\n```\nC";
    const regions = splitBlocks(source);
    expect(regions.map((r) => r.kind)).toEqual(["prose", "code", "prose", "code", "prose"]);
    expectTiles(source, regions);
  });

  it("handles a block at the very start and end, and CRLF line breaks", () => {
    const source = "```\nx\n```";
    expect(splitBlocks(source)).toEqual([
      { kind: "code", start: 0, end: 9, lang: null, open: [0, 3], body: [3, 6], close: [6, 9] },
    ]);
    const crlf = "A\r\n```\r\nx\r\n```\r\nB";
    const regions = splitBlocks(crlf);
    expect(regions.map((r) => r.kind)).toEqual(["prose", "code", "prose"]);
    expectTiles(crlf, regions);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/blocks.test.ts`
Expected: FAIL, because `./blocks` cannot be resolved.

- [ ] **Step 3: Implement**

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
  /** The closing fence line, without its line break. */
  close: [number, number];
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
      lang: info.trim().split(/\s+/)[0].toLowerCase() || null,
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

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/blocks.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/blocks.ts experiments/day3-timing/web/src/speakable/blocks.test.ts
git commit -m "feat(day3): split text into prose and fenced code regions"
```

---

### Task 3: Speak code blocks

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/code.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/code.ts`
- Modify: `experiments/day3-timing/web/src/speakable/build.ts` (full replacement)

**Behaviour:**
- **Read mode:** blocks with 8 non-blank lines or fewer.
  - `"<Language> code."` (or `"Code."`) is a piece on the opening fence.
  - Each non-blank line goes through `scanProse`. A comment marker (`//` not after `:`, or `#` followed by a space, a tab or the line end) becomes the piece "comment", and the comment text is scanned like prose.
  - Blank lines and line breaks are copied verbatim.
  - `"End of code."` is a piece on the closing fence.
- **Summary mode:** longer blocks. One piece `"<Language> code block, N lines, skipped."` covers the whole block.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/code.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { findComment, languageName, lineCount, MAX_READ_LINES } from "./code";
import { findViolation } from "./invariants";
import { toSourceRange } from "./map";

const speak = (source: string) => {
  const st = toSpeakable(source);
  expect(findViolation(st)).toBeNull();
  return st.speakable;
};

describe("reading a short block", () => {
  it("announces the language, reads each line, and closes", () => {
    const source = [
      "```ts",
      "// sum prices",
      "const total = items.reduce((sum, x) => sum + x.price, 0);",
      "```",
    ].join("\n");
    expect(speak(source)).toBe(
      [
        "TypeScript code.",
        "comment sum prices",
        "const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);",
        "End of code.",
      ].join("\n"),
    );
  });

  it("reads a trailing comment after the code on the same line", () => {
    expect(speak("```py\nretries = 3  # try a few times\n```")).toBe(
      "Python code.\nretries equals 3  comment try a few times\nEnd of code.",
    );
  });

  it("says Code when there is no language", () => {
    expect(speak("```\nport: 3000\n```")).toBe("Code.\nport: 3000\nEnd of code.");
    expect(speak("```text\nhello\n```")).toBe("Code.\nhello\nEnd of code.");
  });

  it("keeps blank lines and indentation silent", () => {
    expect(speak("```js\nif (a) {\n\n  run();\n}\n```")).toBe("JavaScript code.\nif (a) {\n\n  run();\n}\nEnd of code.");
  });

  it("highlights the fence lines while the announcement and closing are spoken", () => {
    const source = "```ts\nx\n```";
    const st = toSpeakable(source);
    const announce = st.speakable.indexOf("TypeScript code.");
    expect(toSourceRange(st, announce, announce + 10)).toEqual([0, 5]);
    const close = st.speakable.indexOf("End of code.");
    expect(toSourceRange(st, close, close + 3)).toEqual([8, 11]);
  });

  it("leaves prose around a block unchanged", () => {
    expect(speak("See users.json:\n```\nx\n```\nDone.")).toBe("See users dot json:\nCode.\nx\nEnd of code.\nDone.");
  });
});

describe("summarizing a long block", () => {
  const longBlock = (lines: number, lang = "python") =>
    ["```" + lang, ...Array.from({ length: lines }, (_, i) => `x${i} = ${i}`), "```"].join("\n");

  it("reads up to MAX_READ_LINES lines", () => {
    expect(MAX_READ_LINES).toBe(8);
    expect(speak(longBlock(8))).toMatch(/^Python code\.\nx0 equals 0/);
  });

  it("summarizes longer blocks and maps the summary to the whole block", () => {
    const source = "Intro\n" + longBlock(9) + "\nOutro";
    const st = toSpeakable(source);
    expect(findViolation(st)).toBeNull();
    expect(st.speakable).toBe("Intro\nPython code block, 9 lines, skipped.\nOutro");
    const summary = st.speakable.indexOf("Python");
    const blockStart = source.indexOf("```");
    const blockEnd = source.lastIndexOf("```") + 3;
    expect(toSourceRange(st, summary, summary + 6)).toEqual([blockStart, blockEnd]);
  });

  it("does not count blank lines", () => {
    const source = "```\n" + Array.from({ length: 8 }, (_, i) => `line${i}`).join("\n\n") + "\n```";
    expect(speak(source)).toMatch(/^Code\.\nline0/);
  });

  it("says Code block when there is no language", () => {
    expect(speak(longBlock(9, ""))).toBe("Code block, 9 lines, skipped.");
  });
});

describe("findComment", () => {
  it("finds // and # comments", () => {
    expect(findComment("x = 1 // note")).toEqual({ at: 6, marker: 2 });
    expect(findComment("# install once")).toEqual({ at: 0, marker: 1 });
    expect(findComment("x = 1 #")).toEqual({ at: 6, marker: 1 });
  });

  it("ignores #include, shebangs, a#b, and URLs", () => {
    expect(findComment("#include <stdio.h>")).toBeNull();
    expect(findComment("#!/bin/sh")).toBeNull();
    expect(findComment("a#b")).toBeNull();
    expect(findComment('fetch("https://x.com")')).toBeNull();
  });
});

describe("languageName and lineCount", () => {
  it("names common languages and falls back to speakPart", () => {
    expect(languageName("ts")).toBe("TypeScript");
    expect(languageName("bash")).toBe("Shell");
    expect(languageName("cpp")).toBe("C plus plus");
    expect(languageName("html")).toBe("H T M L");
    expect(languageName("zig")).toBe("zig");
    expect(languageName("plaintext")).toBeNull();
    expect(languageName(null)).toBeNull();
  });

  it("uses the singular for one line", () => {
    expect(lineCount(1)).toBe("1 line");
    expect(lineCount(12)).toBe("12 lines");
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/code.test.ts`
Expected: FAIL, because `./code` cannot be resolved.

- [ ] **Step 3: Implement `code.ts`**

`experiments/day3-timing/web/src/speakable/code.ts`:

```ts
import type { CodeRegion } from "./blocks";
import type { SpeakableBuilder } from "./builder";
import { speakPart } from "./lexicon";
import { scanProse } from "./scan";

/** Blocks with more non-blank lines than this are summarized instead of read. */
export const MAX_READ_LINES = 8;

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  ts: "TypeScript", tsx: "TypeScript", typescript: "TypeScript",
  js: "JavaScript", jsx: "JavaScript", javascript: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", python: "Python",
  sh: "Shell", bash: "Shell", zsh: "Shell", shell: "Shell", console: "Shell",
  json: "JSON", yaml: "YAML", yml: "YAML", toml: "TOML",
  html: "H T M L", css: "C S S", sql: "S Q L",
  rust: "Rust", rs: "Rust", go: "Go", java: "Java", c: "C", cpp: "C plus plus", "c++": "C plus plus",
  ruby: "Ruby", rb: "Ruby", diff: "diff",
};

/** Tags that mean "no particular language". */
const NO_LANGUAGE = new Set(["text", "txt", "plaintext"]);

/** Spoken name of a fence's language tag, or null when there is none. */
export function languageName(lang: string | null): string | null {
  if (!lang || NO_LANGUAGE.has(lang)) return null;
  return LANGUAGE_NAMES[lang] ?? speakPart(lang);
}

/** "1 line", "12 lines". */
export function lineCount(n: number): string {
  return `${n} ${n === 1 ? "line" : "lines"}`;
}

/**
 * Where a comment starts in `line`, and its marker length, or null.
 * `//` (not after ":", so URLs survive) or `#` followed by a space, a tab, or the line end.
 */
export function findComment(line: string): { at: number; marker: number } | null {
  for (let i = 0; i < line.length; i++) {
    if (line.startsWith("//", i) && line[i - 1] !== ":") return { at: i, marker: 2 };
    if (line[i] === "#" && (i + 1 === line.length || line[i + 1] === " " || line[i + 1] === "\t")) {
      return { at: i, marker: 1 };
    }
  }
  return null;
}

/** Speak one non-blank code line, source[start, end): code part, then "comment" and its text. */
function speakLine(builder: SpeakableBuilder, source: string, start: number, end: number): void {
  const comment = findComment(source.slice(start, end));
  if (!comment) {
    scanProse(builder, source, start, end);
    return;
  }
  const at = start + comment.at;
  scanProse(builder, source, start, at);
  builder.addPiece("comment", at, at + comment.marker);
  scanProse(builder, source, at + comment.marker, end);
}

/** Read a short block line by line with an announcement, or summarize a long one. */
export function speakCodeBlock(builder: SpeakableBuilder, source: string, region: CodeRegion): void {
  const [bodyStart, bodyEnd] = region.body;
  const parts = source.slice(bodyStart, bodyEnd).split("\n");
  const nonBlank = parts.filter((part) => part.trim()).length;
  const name = languageName(region.lang);
  const label = name ? `${name} code` : "Code";

  if (nonBlank > MAX_READ_LINES) {
    builder.addPiece(`${label} block, ${lineCount(nonBlank)}, skipped.`, region.start, region.end);
    return;
  }

  builder.addPiece(`${label}.`, ...region.open);
  let pos = bodyStart;
  parts.forEach((part, index) => {
    const lineEnd = pos + part.length;
    const textEnd = part.endsWith("\r") ? lineEnd - 1 : lineEnd;
    if (part.trim()) speakLine(builder, source, pos, textEnd);
    else builder.addVerbatim(pos, textEnd);
    builder.addVerbatim(textEnd, index < parts.length - 1 ? lineEnd + 1 : lineEnd); // "\r" and "\n"
    pos = lineEnd + 1;
  });
  builder.addPiece("End of code.", ...region.close);
}
```

- [ ] **Step 4: Replace `build.ts` to dispatch regions**

`experiments/day3-timing/web/src/speakable/build.ts`:

```ts
import { splitBlocks } from "./blocks";
import { SpeakableBuilder } from "./builder";
import { speakCodeBlock } from "./code";
import { scanProse } from "./scan";
import type { Segment, SpeakableText } from "./types";

/** Rewrite `source` into speakable text (technical words, code blocks), keeping a map back to it. */
export function toSpeakable(source: string): SpeakableText {
  const builder = new SpeakableBuilder(source);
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

- [ ] **Step 5: Run everything, and confirm the samples are still byte-identical**

Run:
```bash
cd experiments/day3-timing/web && npm test && npm run typecheck
npx tsx $TMPDIR/speakable-snapshot.ts $TMPDIR/after.json && cmp $TMPDIR/before.json $TMPDIR/after.json && echo IDENTICAL
```
Expected:
- 103 tests pass (80 existing + 9 blocks + 14 code)
- typecheck is clean
- `IDENTICAL` is printed, because none of the five samples contain fences

Then delete `$TMPDIR/speakable-snapshot.ts`, `$TMPDIR/before.json` and `$TMPDIR/after.json`.

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/code.ts experiments/day3-timing/web/src/speakable/code.test.ts experiments/day3-timing/web/src/speakable/build.ts
git commit -m "feat(day3): speak fenced code blocks"
```

---

### Task 4: `blocks` sample and end-to-end check

**Files:**
- Create: `experiments/day3-timing/inputs/blocks.txt`
- Modify: `experiments/day3-timing/web/index.html`

- [ ] **Step 1: Create the sample**

`experiments/day3-timing/inputs/blocks.txt` has the exact content below, ending with a newline. The outer `~~~~` fence is not part of the file.

~~~~text
To compute the cart total, reduce over the items and apply a discount when it is large enough:

```ts
// sum every item's price
const total = items.reduce((sum, x) => sum + x.price, 0);
if (total >= 100) applyDiscount(total * 0.9); // ten percent off
```

Install the dependencies and start the dev server:

```sh
# install once
npm install
npm run dev -- --port 3000
```

The parser itself is longer. You don't need to follow it line by line:

```python
def parse_document(text: str) -> list[str]:
    """Split text into sentences."""
    sentences = []
    current = []
    for word in text.split():
        current.append(word)
        if word.endswith((".", "!", "?")):
            sentences.append(" ".join(current))
            current = []
    if current:
        sentences.append(" ".join(current))
    return sentences
```

Finally, the config file looks like this:

```
port: 3000
logLevel: debug
```

That's everything you need to get started.
~~~~

- [ ] **Step 2: Add the dropdown option**

In `experiments/day3-timing/web/index.html`, directly after the line `        <option value="complex">complex</option>`, add:

```html
        <option value="blocks">blocks</option>
```

- [ ] **Step 3: Build the speakable text**

Run: `cd experiments/day3-timing/web && npm run speakable -- ../inputs/blocks.txt`

Expected output (before the final segment-count line):

```text
To compute the cart total, reduce over the items and apply a discount when it is large enough:

TypeScript code.
comment sum every item's price
const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);
if (total greater than or equal to 100) apply discount (total times 0.9); comment ten percent off
End of code.

Install the dependencies and start the dev server:

Shell code.
comment install once
N P M install
N P M run dev -- dash dash port 3000
End of code.

The parser itself is longer. You don't need to follow it line by line:

Python code block, 12 lines, skipped.

Finally, the config file looks like this:

Code.
port: 3000
log level: debug
End of code.

That's everything you need to get started.
```

- [ ] **Step 4: Synthesize**

Run: `cd experiments/day3-timing/speech && uv run generate.py ../out/speakable/blocks.txt`
Expected: it ends with `131 words, …s audio → …/out/blocks.{wav,json}` (about 60s). Ignore the Hugging Face warning on stderr.

- [ ] **Step 5: Verify the mapping end to end**

Create `$TMPDIR/check-blocks.ts`, outside the repo:

```ts
import { readFileSync } from "node:fs";
import { mapWords } from "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/web/src/align";
import { toSourceWords } from "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/web/src/speakable/map";

const out = "/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment/experiments/day3-timing/out/";
const st = JSON.parse(readFileSync(`${out}blocks.speakable.json`, "utf8"));
const r = JSON.parse(readFileSync(`${out}blocks.json`, "utf8"));
const placed = toSourceWords(st, mapWords(st.speakable, r.words));
const unmapped = placed.words.filter((w) => w.charStart < 0).length;
console.log({ sameText: r.text === st.speakable, words: placed.words.length, unmapped, noSource: placed.noSource.length });
```

Run: `cd experiments/day3-timing/web && npx tsx $TMPDIR/check-blocks.ts`
Expected: `{ sameText: true, words: 131, unmapped: 0, noSource: 0 }`. Delete the script afterwards.

- [ ] **Step 6: Smoke-test**

A Vite dev server may already be running on port 5173 (the user's). If so, use it and leave it running. Otherwise start `npx vite --port 5173 --strictPort` in the background from `experiments/day3-timing/web`, and stop it when you're done.

Run: `curl -s http://localhost:5173/ | grep -c 'value="blocks"'`
Expected: `1`.

- [ ] **Step 7: Commit**

```bash
git add experiments/day3-timing/inputs/blocks.txt experiments/day3-timing/web/index.html
git commit -m "feat(day3): add code blocks sample"
```

---

### Task 5: Listening check and findings (needs the user)

**Files:**
- Modify: `experiments/day3-timing/FINDINGS.md`

- [ ] **Step 1: The user listens**

Open `http://localhost:5173/`, choose `blocks`, and tick "Show what's spoken". At 1×, confirm:
- "TypeScript code." / "Shell code." / "Code." and "End of code." are spoken, and the fence lines highlight while they are.
- Lines pause between each other.
- Comments are read as "comment …", including the trailing `// ten percent off`.
- The Python block is summarized as "Python code block, 12 lines, skipped." and the whole block highlights.
- The highlight stays in sync.

- [ ] **Step 2: Add a "Code blocks" section to `FINDINGS.md`**

Insert this section directly before `## 8. Changes to TECHNICAL_DECISION.md`, filled in with what the user reported:

```markdown
## 7b. Code blocks

Spec: `docs/superpowers/specs/2026-10-10-speakable-code-blocks-design.md`. Sample: `blocks` (four fenced blocks).

- Words: 131 Kokoro words; unmapped: <n>; no-source: <n>
- Announcements and "End of code." (user): <what was heard>
- Line pauses: <yes/no + notes>
- Comments: <yes/no + notes>
- Long block summary and highlight: <yes/no + notes>
- Still wrong: <list, or "none">
```

- [ ] **Step 3: Commit**

```bash
git add experiments/day3-timing/FINDINGS.md
git commit -m "docs(day3): record code blocks findings"
```
