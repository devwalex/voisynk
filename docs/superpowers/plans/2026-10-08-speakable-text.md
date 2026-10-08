# Speakable Text Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rewrite technical words (file names, paths, URLs, emails, versions, identifiers, flags, key combos, operators) into speakable text before TTS, and keep an exact map back to the source so the page highlights the original text piece by piece.

**Architecture:**
- `toSpeakable(source)` scans the text with an ordered list of regex detectors. Each match is split into **pieces**, where one source range maps to one spoken string ("." → "dot").
- The pieces and the untouched prose become ordered **segments** linking the source text to the spoken text.
- A Node script writes the speakable text for Kokoro.
- The page maps Kokoro's words onto the speakable text with the existing `mapWords`, then translates them back to source ranges with `toSourceWords`.

**Tech Stack:** TypeScript 7, Vite 8, Vitest 5, `tsx` (to run the script), Node 24. Python/Kokoro (`speech/generate.py`) is unchanged.

**Spec:** `docs/superpowers/specs/2026-10-08-speakable-text-design.md`

**Conventions:**
- All paths below are relative to the git worktree root `/Users/usmansalami/projects/voisynk/.worktrees/day3-timing-experiment` (branch `feature/day3-timing-experiment`).
- Commit messages are exactly as given: **no `Co-Authored-By` or other trailer lines.**
- Every code block below was prototyped and passes these tests under the project's `tsconfig`. If a test fails, report it instead of changing expectations.

---

## File Map

All files are under `experiments/day3-timing/web/`.

| File | Responsibility |
| --- | --- |
| `package.json` | Adds `tsx`, `@types/node` and a `speakable` script (modified) |
| `tsconfig.json` | Adds Node types and includes `scripts/` (modified) |
| `src/speakable/types.ts` | `Segment`, `SpeakableText`, `Piece` |
| `src/speakable/lexicon.ts` | Symbol/operator names, pronunciations, extensions, `speakPart`, `splitName`, `speakTechnical` |
| `src/speakable/detectors.ts` | `Detector` interface and the 11 detectors in priority order |
| `src/speakable/invariants.ts` | `findViolation(st)`: checks segment invariants |
| `src/speakable/build.ts` | `toSpeakable(source)`, `identitySpeakable(text)` |
| `src/speakable/map.ts` | `toSourceRange(st, a, b)`, `toSourceWords(st, words)` |
| `src/speakable/*.test.ts` | Vitest tests for each module above |
| `scripts/prepare.ts` | Command line: input file → `out/<name>.speakable.json` + `out/speakable/<name>.txt` |
| `src/main.ts` | Loads speakable text, translates words to source, shares spans (modified) |
| `index.html` | "Show what's spoken" checkbox and `#spoken` block (modified) |

`experiments/day3-timing/FINDINGS.md` gets a new section (modified).

---

### Task 1: Tooling and types

**Files:**
- Modify: `experiments/day3-timing/web/package.json`
- Modify: `experiments/day3-timing/web/tsconfig.json`
- Create: `experiments/day3-timing/web/src/speakable/types.ts`

- [ ] **Step 1: Install the dev dependencies**

Run: `cd experiments/day3-timing/web && npm install -D tsx @types/node`
Expected: `added N packages`. `package.json` `devDependencies` now lists `tsx` and `@types/node`.

- [ ] **Step 2: Add the `speakable` script**

In `experiments/day3-timing/web/package.json`, replace the `"scripts"` block with the block below. Don't name it `prepare`: npm runs a script called `prepare` automatically on every install.

```json
  "scripts": {
    "dev": "vite",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "speakable": "tsx scripts/prepare.ts"
  },
```

- [ ] **Step 3: Update `tsconfig.json`**

Replace the whole file with:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client", "node"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src", "scripts", "vite.config.ts"]
}
```

- [ ] **Step 4: Create `src/speakable/types.ts`**

`experiments/day3-timing/web/src/speakable/types.ts`:

```ts
/** One contiguous mapping between a range of source text and a range of spoken text. */
export interface Segment {
  /** "verbatim": prose copied 1:1. "piece": a technical piece with its own spoken text. */
  kind: "verbatim" | "piece";
  sourceStart: number;
  /** Exclusive. */
  sourceEnd: number;
  spokenStart: number;
  /** Exclusive. */
  spokenEnd: number;
}

/** Source text rewritten for a speech engine, with a map back to the source. */
export interface SpeakableText {
  /** Original text: what the user sees. */
  source: string;
  /** What the speech engine is given. */
  speakable: string;
  /** Ordered in both strings; never overlapping. */
  segments: Segment[];
}

/** One spoken unit produced by a detector. */
export interface Piece {
  /** Absolute offset in the source text. */
  sourceStart: number;
  /** Exclusive. */
  sourceEnd: number;
  /** Non-empty. */
  spoken: string;
}
```

- [ ] **Step 5: Verify**

Run: `cd experiments/day3-timing/web && npm run typecheck && npm test`
Expected: typecheck prints nothing, and 20 tests pass (the existing lookup and align tests).

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/package.json experiments/day3-timing/web/package-lock.json experiments/day3-timing/web/tsconfig.json experiments/day3-timing/web/src/speakable/types.ts
git commit -m "chore(day3): add speakable text types and tooling"
```

---

### Task 2: Lexicon (names, pronunciations, name splitting)

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/lexicon.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/lexicon.ts`

**What it does:**
- `speakPart(part)`: lexicon pronunciation, else 2–4 capitals spelled out ("H T T P"), else unchanged.
- `splitName(text, start)`: splits camelCase, acronyms, `_` and `-` into pieces with absolute offsets, and lowercases ordinary parts.
- `speakTechnical(text, start)`: walks a technical word. Name runs go through `splitName`, symbols in `SYMBOL_NAMES` are spoken by name ("." → "dot"), and other characters are silent.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/lexicon.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { speakPart, speakTechnical, splitName } from "./lexicon";

const spoken = (pieces: { spoken: string }[]) => pieces.map((p) => p.spoken).join(" ");

describe("speakPart", () => {
  it("uses the pronunciation lexicon, case-insensitively", () => {
    expect(speakPart("src")).toBe("source");
    expect(speakPart("NPM")).toBe("N P M");
    expect(speakPart("Ctrl")).toBe("control");
  });

  it("spells out 2–4 capital letters", () => {
    expect(speakPart("HTTP")).toBe("H T T P");
    expect(speakPart("API")).toBe("A P I");
  });

  it("leaves anything else unchanged", () => {
    expect(speakPart("json")).toBe("json");
    expect(speakPart("P")).toBe("P");
    expect(speakPart("README5")).toBe("README5");
  });
});

describe("splitName", () => {
  it("splits camelCase and lowercases ordinary parts", () => {
    expect(spoken(splitName("getUserById", 0))).toBe("get user by I D");
  });

  it("splits acronyms from the following word", () => {
    expect(spoken(splitName("HTTPServer", 0))).toBe("H T T P server");
  });

  it("treats _ and - as silent separators", () => {
    expect(spoken(splitName("user_id", 0))).toBe("user I D");
    expect(spoken(splitName("fetch-user", 0))).toBe("fetch user");
  });

  it("records absolute source offsets for each part", () => {
    expect(splitName("user_id", 10)).toEqual([
      { sourceStart: 10, sourceEnd: 14, spoken: "user" },
      { sourceStart: 15, sourceEnd: 17, spoken: "I D" },
    ]);
  });
});

describe("speakTechnical", () => {
  it("names symbols, splits names, and drops other characters", () => {
    expect(spoken(speakTechnical("users.json", 0))).toBe("users dot json");
    expect(spoken(speakTechnical("a/b?q=1&x#top", 0))).toBe("a slash b question mark q equals 1 and x hash top");
    expect(spoken(speakTechnical("host:8080", 0))).toBe("host 8080");
  });

  it("maps each symbol to its own source character", () => {
    expect(speakTechnical("a.b", 5)).toEqual([
      { sourceStart: 5, sourceEnd: 6, spoken: "a" },
      { sourceStart: 6, sourceEnd: 7, spoken: "dot" },
      { sourceStart: 7, sourceEnd: 8, spoken: "b" },
    ]);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/lexicon.test.ts`
Expected: FAIL, because `./lexicon` cannot be resolved.

- [ ] **Step 3: Implement**

`experiments/day3-timing/web/src/speakable/lexicon.ts`:

```ts
import type { Piece } from "./types";

/** How single symbols are spoken inside technical words. */
export const SYMBOL_NAMES: Readonly<Record<string, string>> = {
  ".": "dot",
  "/": "slash",
  "@": "at",
  "?": "question mark",
  "=": "equals",
  "&": "and",
  "#": "hash",
  "+": "plus",
};

/** Operators spoken when they stand alone between spaces. Spaced "-" and "/" are prose. */
export const OPERATOR_NAMES: Readonly<Record<string, string>> = {
  "===": "strictly equals",
  "!==": "strictly not equal to",
  "=>": "arrow",
  "->": "arrow",
  ">=": "greater than or equal to",
  "<=": "less than or equal to",
  "==": "equals",
  "!=": "not equal to",
  "&&": "and",
  "||": "or",
  "=": "equals",
  "+": "plus",
  "*": "times",
  "%": "mod",
  "<": "less than",
  ">": "greater than",
};

/** Special pronunciations for whole name parts, keyed by lowercase. */
export const PRONUNCIATIONS: Readonly<Record<string, string>> = {
  src: "source",
  npm: "N P M",
  io: "I O",
  id: "I D",
  ts: "T S",
  js: "J S",
  md: "M D",
  readme: "read me",
  ctrl: "control",
  cmd: "command",
  alt: "alt",
  shift: "shift",
};

export const FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  "json", "ts", "tsx", "js", "jsx", "mjs", "cjs", "md", "py", "txt", "yaml", "yml", "toml",
  "html", "css", "sh", "rs", "go", "java", "c", "h", "cpp", "wav", "png", "jpg", "svg", "pdf", "lock",
]);

/** How one name part is spoken: lexicon, else 2–4 capitals spelled out, else unchanged. */
export function speakPart(part: string): string {
  const known = PRONUNCIATIONS[part.toLowerCase()];
  if (known) return known;
  if (/^[A-Z]{2,4}$/.test(part)) return part.split("").join(" ");
  return part;
}

/** Name parts: camelCase words, acronyms, lowercase runs, digit runs. "_" and "-" are skipped. */
const NAME_PART = /[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g;

/**
 * Split a name like "getUserById", "HTTPServer", "user_id" or "fetch-user" into pieces.
 * `start` is the name's absolute offset in the source. Separators ("_", "-") are silent.
 */
export function splitName(text: string, start: number): Piece[] {
  const pieces: Piece[] = [];
  for (const match of text.matchAll(NAME_PART)) {
    const part = match[0];
    const spoken = speakPart(part);
    pieces.push({
      sourceStart: start + match.index,
      sourceEnd: start + match.index + part.length,
      spoken: spoken === part ? part.toLowerCase() : spoken,
    });
  }
  return pieces;
}

/**
 * Speak a technical word symbol by symbol: name runs via `splitName`, symbols in
 * SYMBOL_NAMES by name, anything else silent. Used for URLs, emails, paths, file names
 * and dotted names.
 */
export function speakTechnical(text: string, start: number): Piece[] {
  const pieces: Piece[] = [];
  for (const match of text.matchAll(/[A-Za-z0-9_-]+|[^A-Za-z0-9_-]/g)) {
    const token = match[0];
    const at = start + match.index;
    if (/^[A-Za-z0-9_-]/.test(token)) {
      pieces.push(...splitName(token, at));
    } else if (SYMBOL_NAMES[token]) {
      pieces.push({ sourceStart: at, sourceEnd: at + 1, spoken: SYMBOL_NAMES[token] });
    }
  }
  return pieces;
}
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/lexicon.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/lexicon.ts experiments/day3-timing/web/src/speakable/lexicon.test.ts
git commit -m "feat(day3): add speakable lexicon and name splitting"
```

---

### Task 3: Detectors

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/detectors.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/detectors.ts`

**What it does:**
- Each detector has a sticky regex (flag `y`) tried at one position, and a `split` function that turns the match into pieces. Returning `[]` rejects the match.
- The order of `DETECTORS` is the priority.
- The rejection rules keep prose intact:
  - `path` needs an anchor (`./`, `/`, `~/`), 3+ segments, or a known extension, and isn't all numbers.
  - `fileName` needs a known extension.
  - `version` needs `v` or 3+ parts.
  - `dottedName` rejects all-single-letter parts.
  - `identifier` needs `_`, a lowercase→uppercase change, or an acronym before a word.
  - `operator` needs a space before and after.
  - `pronounced` skips `id`, `shift` and `alt`.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/detectors.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { DETECTORS } from "./detectors";

/** Run one detector at the start of `text`; returns the spoken words, or null if it doesn't apply. */
function run(name: string, text: string): string | null {
  const detector = DETECTORS.find((d) => d.name === name)!;
  detector.pattern.lastIndex = 0;
  const match = detector.pattern.exec(text);
  if (!match) return null;
  const pieces = detector.split(match[0], 0);
  return pieces.length ? pieces.map((p) => p.spoken).join(" ") : null;
}

/** The matched source text, so tests can check where a match ends. */
function matched(name: string, text: string): string | null {
  const detector = DETECTORS.find((d) => d.name === name)!;
  detector.pattern.lastIndex = 0;
  return detector.pattern.exec(text)?.[0] ?? null;
}

describe("detector order", () => {
  it("lists detectors in priority order", () => {
    expect(DETECTORS.map((d) => d.name)).toEqual([
      "url", "email", "path", "fileName", "version", "dottedName",
      "flag", "keyCombo", "identifier", "operator", "pronounced",
    ]);
  });
});

describe("url", () => {
  it("drops the scheme and www, and names dots and slashes", () => {
    expect(run("url", "https://www.github.com/voisynk/core")).toBe("github dot com slash voisynk slash core");
    expect(run("url", "https://github.com/voisynk/core/blob/main/README.md")).toBe(
      "github dot com slash voisynk slash core slash blob slash main slash read me dot M D",
    );
  });

  it("excludes trailing punctuation", () => {
    expect(matched("url", "https://x.com/a.")).toBe("https://x.com/a");
    expect(matched("url", "https://x.com),")).toBe("https://x.com");
  });
});

describe("email", () => {
  it("speaks @ as at", () => {
    expect(run("email", "dev@voisynk.io")).toBe("dev at voisynk dot I O");
  });
});

describe("path", () => {
  it("speaks slashes and the file name", () => {
    expect(run("path", "src/utils/fetch-user.ts")).toBe("source slash utils slash fetch user dot T S");
    expect(run("path", "docs/README.md")).toBe("docs slash read me dot M D");
    expect(run("path", "./a/b")).toBe("dot slash a slash b");
  });

  it("leaves short prose slashes and dates alone", () => {
    expect(run("path", "and/or")).toBeNull();
    expect(run("path", "km/h")).toBeNull();
    expect(run("path", "10/08/2026")).toBeNull();
  });
});

describe("fileName", () => {
  it("speaks known extensions", () => {
    expect(run("fileName", "users.json")).toBe("users dot json");
    expect(run("fileName", "Node.js")).toBe("node dot J S");
  });

  it("does not include a sentence-ending full stop", () => {
    expect(matched("fileName", "users.json.")).toBe("users.json");
  });

  it("ignores unknown extensions", () => {
    expect(run("fileName", "e.g")).toBeNull();
    expect(run("fileName", "x.price")).toBeNull();
  });
});

describe("version", () => {
  it("speaks v as version and dots as point", () => {
    expect(run("version", "v2.3.1-beta")).toBe("version 2 point 3 point 1 beta");
    expect(run("version", "1.2.3")).toBe("1 point 2 point 3");
  });

  it("leaves two-part numbers to the speech engine", () => {
    expect(run("version", "3.14")).toBeNull();
    expect(run("version", "1.5")).toBeNull();
  });
});

describe("dottedName", () => {
  it("speaks member access", () => {
    expect(run("dottedName", "reader.play")).toBe("reader dot play");
    expect(run("dottedName", "x.price")).toBe("x dot price");
  });

  it("leaves single-letter abbreviations alone", () => {
    expect(run("dottedName", "e.g")).toBeNull();
    expect(run("dottedName", "U.S")).toBeNull();
  });
});

describe("flag", () => {
  it("speaks each leading dash", () => {
    expect(run("flag", "--save-dev")).toBe("dash dash save dev");
    expect(run("flag", "-v")).toBe("dash v");
  });
});

describe("keyCombo", () => {
  it("speaks modifiers and keys", () => {
    expect(run("keyCombo", "Ctrl+Shift+P")).toBe("control shift P");
  });

  it("needs a modifier first", () => {
    expect(run("keyCombo", "a+b")).toBeNull();
  });
});

describe("identifier", () => {
  it("splits code-style names", () => {
    expect(run("identifier", "getUserById")).toBe("get user by I D");
    expect(run("identifier", "user_id")).toBe("user I D");
    expect(run("identifier", "HTTPServer")).toBe("H T T P server");
  });

  it("leaves ordinary words alone", () => {
    expect(run("identifier", "Voisynk")).toBeNull();
    expect(run("identifier", "NASA")).toBeNull();
    expect(run("identifier", "IDs")).toBeNull();
  });
});

describe("operator", () => {
  /** Operators need a space before them, so test at offset `i` inside a sentence. */
  const at = (text: string, i: number) => {
    const detector = DETECTORS.find((d) => d.name === "operator")!;
    detector.pattern.lastIndex = i;
    const m = detector.pattern.exec(text);
    return m ? detector.split(m[0], i)[0].spoken : null;
  };

  it("names operators that stand between spaces", () => {
    expect(at("x => y", 2)).toBe("arrow");
    expect(at("a >= 1", 2)).toBe("greater than or equal to");
    expect(at("a === b", 2)).toBe("strictly equals");
    expect(at("in < 2s", 3)).toBe("less than");
    expect(at("type >Reload", 5)).toBeNull();
    expect(at("tool - a", 5)).toBeNull();
  });
});

describe("pronounced", () => {
  it("respells known bare words", () => {
    expect(run("pronounced", "npm")).toBe("N P M");
    expect(run("pronounced", "src")).toBe("source");
  });

  it("leaves ordinary words in the lexicon alone", () => {
    expect(run("pronounced", "ID")).toBeNull();
    expect(run("pronounced", "Shift")).toBeNull();
    expect(run("pronounced", "Alt")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/detectors.test.ts`
Expected: FAIL, because `./detectors` cannot be resolved.

- [ ] **Step 3: Implement**

`experiments/day3-timing/web/src/speakable/detectors.ts`:

```ts
import {
  FILE_EXTENSIONS,
  OPERATOR_NAMES,
  PRONUNCIATIONS,
  speakPart,
  speakTechnical,
  splitName,
} from "./lexicon";
import type { Piece } from "./types";

export interface Detector {
  name: string;
  /** Sticky regex (flag "y"), tried at a word-start position. */
  pattern: RegExp;
  /** Turn the match at absolute offset `start` into pieces. Returning [] rejects the match. */
  split(match: string, start: number): Piece[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OPERATORS = Object.keys(OPERATOR_NAMES).sort((a, b) => b.length - a.length);

/** Words in PRONUNCIATIONS that are also ordinary prose words. */
const PROSE_WORDS = new Set(["id", "shift", "alt"]);

const url: Detector = {
  name: "url",
  // Last char may not be trailing punctuation, so "see https://x.com." keeps its full stop.
  pattern: /https?:\/\/\S*[^\s.,;:!?)\]]/y,
  split(match, start) {
    const scheme = /^https?:\/\/(?:www\.)?/.exec(match)![0];
    return speakTechnical(match.slice(scheme.length), start + scheme.length);
  },
};

const email: Detector = {
  name: "email",
  pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?![\w@])/y,
  split: speakTechnical,
};

const path: Detector = {
  name: "path",
  pattern: /(?:\.{1,2}\/|~\/|\/)?[\w-]+(?:\.[\w-]+)*(?:\/[\w-]+(?:\.[\w-]+)*)+(?![\w/])/y,
  split(match, start) {
    const segments = match.replace(/^(?:\.{1,2}|~)?\//, "").split("/");
    const anchored = /^(?:\.{1,2}\/|~\/|\/)/.test(match);
    const last = segments[segments.length - 1];
    const ext = last.includes(".") ? last.slice(last.lastIndexOf(".") + 1).toLowerCase() : "";
    if (segments.every((s) => /^\d+$/.test(s))) return []; // dates like 10/08/2026
    if (!anchored && segments.length < 3 && !FILE_EXTENSIONS.has(ext)) return []; // and/or, km/h
    return speakTechnical(match, start);
  },
};

const fileName: Detector = {
  name: "fileName",
  pattern: /[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+(?![\w])/y,
  split(match, start) {
    const ext = match.slice(match.lastIndexOf(".") + 1).toLowerCase();
    return FILE_EXTENSIONS.has(ext) ? speakTechnical(match, start) : [];
  },
};

const version: Detector = {
  name: "version",
  pattern: /v?\d+(?:\.\d+)+(?:-[A-Za-z0-9]+)?(?![\w.]?\w)/y,
  split(match, start) {
    const hasV = match.startsWith("v");
    const dash = match.indexOf("-");
    const numbers = (dash === -1 ? match : match.slice(0, dash)).slice(hasV ? 1 : 0);
    if (!hasV && numbers.split(".").length < 3) return []; // 3.14 stays prose
    const pieces: Piece[] = [];
    if (hasV) pieces.push({ sourceStart: start, sourceEnd: start + 1, spoken: "version" });
    for (const m of numbers.matchAll(/\d+|\./g)) {
      const at = start + (hasV ? 1 : 0) + m.index;
      pieces.push({ sourceStart: at, sourceEnd: at + m[0].length, spoken: m[0] === "." ? "point" : m[0] });
    }
    if (dash !== -1) pieces.push(...splitName(match.slice(dash + 1), start + dash + 1));
    return pieces;
  },
};

const dottedName: Detector = {
  name: "dottedName",
  pattern: /[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?![\w])/y,
  split(match, start) {
    if (match.split(".").every((part) => part.length === 1)) return []; // e.g., a.m., U.S.
    return speakTechnical(match, start);
  },
};

const flag: Detector = {
  name: "flag",
  pattern: /--?[A-Za-z][A-Za-z0-9-]*(?![\w])/y,
  split(match, start) {
    const dashes = match.startsWith("--") ? 2 : 1;
    const pieces: Piece[] = [];
    for (let i = 0; i < dashes; i++) {
      pieces.push({ sourceStart: start + i, sourceEnd: start + i + 1, spoken: "dash" });
    }
    return [...pieces, ...splitName(match.slice(dashes), start + dashes)];
  },
};

const keyCombo: Detector = {
  name: "keyCombo",
  pattern: /(?:ctrl|cmd|alt|shift|option|meta)(?:\+[A-Za-z0-9]+)+(?![\w])/iy,
  split(match, start) {
    const pieces: Piece[] = [];
    for (const m of match.matchAll(/[A-Za-z0-9]+/g)) {
      const at = start + m.index;
      pieces.push({ sourceStart: at, sourceEnd: at + m[0].length, spoken: speakPart(m[0]) });
    }
    return pieces;
  },
};

const identifier: Detector = {
  name: "identifier",
  pattern: /[A-Za-z_][A-Za-z0-9_]*(?![\w])/y,
  split(match, start) {
    const isCode = match.includes("_") || /[a-z][A-Z]/.test(match) || /[A-Z]{2,}[a-z]{2,}/.test(match);
    return isCode ? splitName(match, start) : [];
  },
};

const operator: Detector = {
  name: "operator",
  pattern: new RegExp(`(?<=\\s)(?:${OPERATORS.map(escape).join("|")})(?=\\s|$)`, "y"),
  split(match, start) {
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken: OPERATOR_NAMES[match] }];
  },
};

const pronounced: Detector = {
  name: "pronounced",
  pattern: /[A-Za-z]+(?![\w])/y,
  split(match, start) {
    const lower = match.toLowerCase();
    if (!PRONUNCIATIONS[lower] || PROSE_WORDS.has(lower)) return [];
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken: PRONUNCIATIONS[lower] }];
  },
};

/** In priority order: the first detector that returns pieces wins. */
export const DETECTORS: readonly Detector[] = [
  url,
  email,
  path,
  fileName,
  version,
  dottedName,
  flag,
  keyCombo,
  identifier,
  operator,
  pronounced,
];
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/detectors.test.ts`
Expected: PASS, 21 tests.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/detectors.ts experiments/day3-timing/web/src/speakable/detectors.test.ts
git commit -m "feat(day3): add technical word detectors"
```

---

### Task 4: `toSpeakable` and invariants

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/build.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/invariants.ts`
- Create: `experiments/day3-timing/web/src/speakable/build.ts`

**What it does:**
- `toSpeakable` scans left to right. At each word start (where the previous character is not `[A-Za-z0-9_]`), the first detector returning pieces wins. Text between matches becomes verbatim segments.
- Pieces are separated from their neighbours by one space, except before closing punctuation and after opening punctuation. Those inserted spaces belong to no segment.
- `identitySpeakable(text)` is the "no speakable step" mapping.
- `findViolation` checks:
  1. segments are ordered and non-overlapping in both strings
  2. every non-space spoken character is covered
  3. verbatim text is identical in source and speakable
  4. pieces are non-blank

The golden test reads `experiments/day3-timing/inputs/*.txt` via `new URL("../../../inputs/", import.meta.url)`.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/build.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { identitySpeakable, toSpeakable } from "./build";
import { findViolation } from "./invariants";

const INPUTS = new URL("../../../inputs/", import.meta.url);
const input = (name: string) => readFileSync(new URL(`${name}.txt`, INPUTS), "utf8").trim();
const speak = (text: string) => toSpeakable(text).speakable;

describe("toSpeakable", () => {
  it("builds verbatim and piece segments", () => {
    const st = toSpeakable("see users.json now");
    expect(st.speakable).toBe("see users dot json now");
    expect(st.segments).toEqual([
      { kind: "verbatim", sourceStart: 0, sourceEnd: 4, spokenStart: 0, spokenEnd: 4 },
      { kind: "piece", sourceStart: 4, sourceEnd: 9, spokenStart: 4, spokenEnd: 9 },
      { kind: "piece", sourceStart: 9, sourceEnd: 10, spokenStart: 10, spokenEnd: 13 },
      { kind: "piece", sourceStart: 10, sourceEnd: 14, spokenStart: 14, spokenEnd: 18 },
      { kind: "verbatim", sourceStart: 14, sourceEnd: 18, spokenStart: 18, spokenEnd: 22 },
    ]);
  });

  it("keeps a sentence-ending full stop as prose, without a space", () => {
    expect(speak("see users.json.")).toBe("see users dot json.");
  });

  it("separates pieces from glued text, except around brackets and quotes", () => {
    expect(speak("applyDiscount(total * 0.9);")).toBe("apply discount (total times 0.9);");
    expect(speak("run `npm install`")).toBe("run `N P M install`");
  });

  it("leaves plain prose unchanged", () => {
    for (const name of ["hello", "messy", "long"]) {
      expect(speak(input(name))).toBe(input(name));
    }
  });

  it("leaves prose look-alikes unchanged", () => {
    for (const text of [
      "e.g.", "a.m.", "U.S.", "Dr. Smith", "in 2026.", "3.14", "1.5", "95%", "well-known",
      ">Reload", "x-ray", "and/or", "km/h", "Voisynk - a reading tool", "the ID card", "press Shift",
    ]) {
      expect(speak(text)).toBe(text);
    }
  });

  it("speaks every line of code.txt as designed", () => {
    const lines = input("code").split("\n").filter(Boolean).map(speak);
    expect(lines).toEqual([
      "To install it, run `N P M install voisynk dash dash save dev` and then call `reader dot play ({ speed: 1.5 })` from your app.",
      "The function get user by I D takes a user I D and returns null if the record in users dot json is missing; see source slash utils slash fetch user dot T S line 42.",
      "Here is the loop that computes the total:",
      "const total equals items dot reduce ((sum, x) arrow sum plus x dot price, 0);",
      "if (total greater than or equal to 100) { apply discount (total times 0.9); }",
      "Docs live at github dot com slash voisynk slash core slash blob slash main slash read me dot M D, and bugs go to dev at voisynk dot I O. We tested version 2 point 3 point 1 beta on Node 24 with a 95% pass rate.",
      "Press control shift P, type >Reload, and the app restarts, usually in less than 2s (about 3x faster than before).",
    ]);
  });

  it("produces well-formed segments for every input", () => {
    for (const name of ["hello", "messy", "long", "code"]) {
      expect(findViolation(toSpeakable(input(name)))).toBeNull();
    }
  });
});

describe("identitySpeakable", () => {
  it("maps text onto itself", () => {
    const st = identitySpeakable("Hello there");
    expect(st.speakable).toBe("Hello there");
    expect(st.segments).toEqual([
      { kind: "verbatim", sourceStart: 0, sourceEnd: 11, spokenStart: 0, spokenEnd: 11 },
    ]);
    expect(findViolation(st)).toBeNull();
  });
});

describe("findViolation", () => {
  it("reports a verbatim segment whose text differs", () => {
    const st = identitySpeakable("abc");
    expect(findViolation({ ...st, speakable: "abd" })).toMatch(/verbatim text differs/);
  });

  it("reports uncovered spoken text", () => {
    expect(findViolation({ source: "a", speakable: "ab", segments: identitySpeakable("a").segments })).toMatch(
      /uncovered/,
    );
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/build.test.ts`
Expected: FAIL, because `./build` cannot be resolved.

- [ ] **Step 3: Implement `invariants.ts`**

`experiments/day3-timing/web/src/speakable/invariants.ts`:

```ts
import type { SpeakableText } from "./types";

/** Describe the first broken invariant of `st`, or return null if it is well-formed. */
export function findViolation(st: SpeakableText): string | null {
  const covered = new Array<boolean>(st.speakable.length).fill(false);
  let prev: SpeakableText["segments"][number] | null = null;

  for (const s of st.segments) {
    const where = `segment ${JSON.stringify(s)}`;
    if (s.sourceStart >= s.sourceEnd || s.spokenStart >= s.spokenEnd) return `empty ${where}`;
    if (s.sourceEnd > st.source.length || s.spokenEnd > st.speakable.length) return `out of bounds ${where}`;
    if (prev && (s.sourceStart < prev.sourceEnd || s.spokenStart < prev.spokenEnd)) {
      return `out of order or overlapping ${where}`;
    }
    const spoken = st.speakable.slice(s.spokenStart, s.spokenEnd);
    if (s.kind === "verbatim" && spoken !== st.source.slice(s.sourceStart, s.sourceEnd)) {
      return `verbatim text differs in ${where}`;
    }
    if (s.kind === "piece" && !spoken.trim()) return `blank piece ${where}`;
    for (let i = s.spokenStart; i < s.spokenEnd; i++) covered[i] = true;
    prev = s;
  }

  for (let i = 0; i < st.speakable.length; i++) {
    if (!covered[i] && st.speakable[i] !== " ") return `uncovered character ${JSON.stringify(st.speakable[i])} at ${i}`;
  }
  return null;
}
```

- [ ] **Step 4: Implement `build.ts`**

`experiments/day3-timing/web/src/speakable/build.ts`:

```ts
import { DETECTORS } from "./detectors";
import type { Piece, Segment, SpeakableText } from "./types";

const WORD_CHAR = /[A-Za-z0-9_]/;
/** No space is inserted before these (after a piece) or after these (before a piece). */
const CLOSING = /^[.,;:!?)\]}"'`]/;
const OPENING = /[(\[{"'`]$/;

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

/** Rewrite technical words in `source` into speakable text, keeping a map back to the source. */
export function toSpeakable(source: string): SpeakableText {
  const segments: Segment[] = [];
  let speakable = "";
  let lastKind: Segment["kind"] | null = null;

  const append = (kind: Segment["kind"], text: string, sourceStart: number, sourceEnd: number) => {
    // Separate pieces from their neighbours with a space so each piece is its own spoken word,
    // except before closing punctuation ("json.") or after opening punctuation ("`npm").
    const needsSpace =
      lastKind !== null &&
      !/\s$/.test(speakable) &&
      !/^\s/.test(text) &&
      (kind === "piece"
        ? lastKind === "piece" || !OPENING.test(speakable)
        : !CLOSING.test(text));
    if (needsSpace) speakable += " ";
    segments.push({ kind, sourceStart, sourceEnd, spokenStart: speakable.length, spokenEnd: speakable.length + text.length });
    speakable += text;
    lastKind = kind;
  };

  let verbatimStart = 0;
  const flushVerbatim = (end: number) => {
    if (end > verbatimStart) append("verbatim", source.slice(verbatimStart, end), verbatimStart, end);
  };

  let i = 0;
  while (i < source.length) {
    const found = isWordStart(source, i) ? detect(source, i) : null;
    if (!found) {
      i++;
      continue;
    }
    flushVerbatim(i);
    for (const piece of found.pieces) append("piece", piece.spoken, piece.sourceStart, piece.sourceEnd);
    i = found.end;
    verbatimStart = i;
  }
  flushVerbatim(source.length);

  return { source, speakable, segments };
}

/** A SpeakableText that speaks `text` exactly as written (no speakable step). */
export function identitySpeakable(text: string): SpeakableText {
  const segments: Segment[] = text
    ? [{ kind: "verbatim", sourceStart: 0, sourceEnd: text.length, spokenStart: 0, spokenEnd: text.length }]
    : [];
  return { source: text, speakable: text, segments };
}
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/build.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 6: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/build.ts experiments/day3-timing/web/src/speakable/invariants.ts experiments/day3-timing/web/src/speakable/build.test.ts
git commit -m "feat(day3): build speakable text with source segments"
```

---

### Task 5: Map spoken ranges back to the source

**Files:**
- Create: `experiments/day3-timing/web/src/speakable/map.test.ts`
- Create: `experiments/day3-timing/web/src/speakable/map.ts`

**What it does:**
- `toSourceRange(st, a, b)` unions every segment overlapping the spoken range `[a, b)`. Verbatim segments translate exactly, and pieces contribute their whole source range. It returns `null` if nothing overlaps.
- `toSourceWords(st, words)` applies this to every word placed by `mapWords`.

- [ ] **Step 1: Write the failing tests**

`experiments/day3-timing/web/src/speakable/map.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { toSpeakable } from "./build";
import { toSourceRange, toSourceWords } from "./map";

// source:    "see users.json now"
// speakable: "see users dot json now"
const st = toSpeakable("see users.json now");
const spokenRange = (word: string): [number, number] => {
  const at = st.speakable.indexOf(word);
  return [at, at + word.length];
};

describe("toSourceRange", () => {
  it("translates a range inside a verbatim segment exactly", () => {
    expect(toSourceRange(st, ...spokenRange("see"))).toEqual([0, 3]);
    expect(toSourceRange(st, ...spokenRange("now"))).toEqual([15, 18]);
  });

  it("maps a spoken piece to its whole source range", () => {
    expect(toSourceRange(st, ...spokenRange("dot"))).toEqual([9, 10]);
    expect(toSourceRange(st, ...spokenRange("json"))).toEqual([10, 14]);
    expect(toSourceRange(st, 11, 12)).toEqual([9, 10]); // inside "dot"
  });

  it("unions a range spanning several segments", () => {
    expect(toSourceRange(st, ...spokenRange("users dot json"))).toEqual([4, 14]);
  });

  it("returns null for a range covering only an inserted space", () => {
    const space = st.speakable.indexOf(" dot");
    expect(toSourceRange(st, space, space + 1)).toBeNull();
  });
});

describe("toSourceWords", () => {
  const word = (text: string, charStart: number, charEnd: number) => ({ text, start: 0, end: 0, charStart, charEnd });

  it("moves mapped words onto source ranges and keeps unmapped words", () => {
    const result = toSourceWords(st, [
      word("see", ...spokenRange("see")),
      word("dot", ...spokenRange("dot")),
      word("Doctor", -1, -1),
    ]);
    expect(result.words.map((w) => [w.charStart, w.charEnd])).toEqual([
      [0, 3],
      [9, 10],
      [-1, -1],
    ]);
    expect(result.noSource).toEqual([]);
  });

  it("reports words that land only on inserted spaces", () => {
    const space = st.speakable.indexOf(" dot");
    const result = toSourceWords(st, [word(" ", space, space + 1)]);
    expect(result.words[0].charStart).toBe(-1);
    expect(result.noSource).toEqual([0]);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `cd experiments/day3-timing/web && npx vitest run src/speakable/map.test.ts`
Expected: FAIL, because `./map` cannot be resolved.

- [ ] **Step 3: Implement**

`experiments/day3-timing/web/src/speakable/map.ts`:

```ts
import type { MappedWord } from "../types";
import type { SpeakableText } from "./types";

/**
 * Translate a range of spoken text back to the source.
 * Verbatim segments translate exactly; a piece maps to its whole source range.
 * Returns null when the range touches no segment (e.g. only an inserted space).
 */
export function toSourceRange(
  st: SpeakableText,
  spokenStart: number,
  spokenEnd: number,
): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of st.segments) {
    if (s.spokenEnd <= spokenStart || s.spokenStart >= spokenEnd) continue;
    if (s.kind === "piece") {
      lo = Math.min(lo, s.sourceStart);
      hi = Math.max(hi, s.sourceEnd);
    } else {
      const from = Math.max(spokenStart, s.spokenStart);
      const to = Math.min(spokenEnd, s.spokenEnd);
      lo = Math.min(lo, s.sourceStart + (from - s.spokenStart));
      hi = Math.max(hi, s.sourceStart + (to - s.spokenStart));
    }
  }
  return lo === Infinity ? null : [lo, hi];
}

/**
 * Move words placed on the speakable text (by `mapWords`) over to the source text.
 * Words whose spoken range has no source (only inserted spaces) become unmapped and
 * their indices are returned in `noSource`.
 */
export function toSourceWords(
  st: SpeakableText,
  words: readonly MappedWord[],
): { words: MappedWord[]; noSource: number[] } {
  const noSource: number[] = [];
  const placed = words.map((word, i) => {
    if (word.charStart < 0) return word;
    const range = toSourceRange(st, word.charStart, word.charEnd);
    if (!range) {
      noSource.push(i);
      return { ...word, charStart: -1, charEnd: -1 };
    }
    return { ...word, charStart: range[0], charEnd: range[1] };
  });
  return { words: placed, noSource };
}
```

- [ ] **Step 4: Run all tests and typecheck**

Run: `cd experiments/day3-timing/web && npm test && npm run typecheck`
Expected: 66 tests pass (20 existing + 46 new), and typecheck is clean.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/src/speakable/map.ts experiments/day3-timing/web/src/speakable/map.test.ts
git commit -m "feat(day3): map spoken ranges back to source text"
```

---

### Task 6: `prepare` script

**Files:**
- Create: `experiments/day3-timing/web/scripts/prepare.ts`

- [ ] **Step 1: Create the script**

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
const st = toSpeakable(readFileSync(inputPath, "utf8").trim());
const violation = findViolation(st);
if (violation) fail(`invalid speakable text for ${name}: ${violation}`);

mkdirSync(`${OUT_DIR}speakable`, { recursive: true });
writeFileSync(`${OUT_DIR}${name}.speakable.json`, JSON.stringify(st, null, 2));
writeFileSync(`${OUT_DIR}speakable/${name}.txt`, st.speakable);

const pieces = st.segments.filter((s) => s.kind === "piece").length;
console.log(st.speakable);
console.log(`\n${st.segments.length - pieces} verbatim + ${pieces} piece segments → ${OUT_DIR}${name}.speakable.json`);
```

- [ ] **Step 2: Check the error path**

Run: `cd experiments/day3-timing/web && npm run speakable -- ../inputs/nope.txt; echo "exit=$?"`
Expected: `input file not found: ../inputs/nope.txt` and a non-zero exit.

- [ ] **Step 3: Run it on `code.txt`**

Run: `cd experiments/day3-timing/web && npm run speakable -- ../inputs/code.txt`
Expected: it prints the speakable text, which includes `users dot json`, `github dot com slash voisynk` and `arrow`. The last line is `21 verbatim + 69 piece segments → …/out/code.speakable.json`. The files `experiments/day3-timing/out/code.speakable.json` and `experiments/day3-timing/out/speakable/code.txt` exist (`out/` is gitignored).

- [ ] **Step 4: Typecheck**

Run: `cd experiments/day3-timing/web && npm run typecheck`
Expected: no output.

- [ ] **Step 5: Commit**

```bash
git add experiments/day3-timing/web/scripts/prepare.ts
git commit -m "feat(day3): add speakable prepare script"
```

---

### Task 7: Page integration

**Files:**
- Modify: `experiments/day3-timing/web/src/main.ts` (full replacement)
- Modify: `experiments/day3-timing/web/index.html`

**What changes:**
- `load()` fetches `/<name>.speakable.json` alongside `/<name>.json`. Vite answers a missing file with `index.html`, so it checks the content-type and falls back to `identitySpeakable`.
- It refuses a speech file that was generated from different text.
- Words are mapped onto the speakable text, then moved to source ranges with `toSourceWords`.
- `render` gives each distinct source range one span, shared by every word that maps to it (spoken "N", "P", "M" all light `npm`).
- A "Show what's spoken" checkbox reveals the speakable text.

- [ ] **Step 1: Replace `src/main.ts`**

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
    if (st.speakable !== result.text) {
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

- [ ] **Step 2: Update `index.html`**

In `experiments/day3-timing/web/index.html`, make three edits:

(a) Inside `<style>`, after the `#unmapped { ... }` rule, add:

```css
      #spoken {
        white-space: pre-wrap;
        font-family: ui-monospace, monospace;
        font-size: 0.9rem;
        background: #f1f3f5;
        padding: 0.75rem;
        border-radius: 6px;
      }
```

(b) Inside `<div class="controls">`, after the `</select>` that closes `#speed`, add:

```html
      <label><input type="checkbox" id="show-spoken" /> Show what's spoken</label>
```

(c) Directly after `<p id="text"></p>`, add:

```html
    <pre id="spoken" hidden></pre>
```

- [ ] **Step 3: Typecheck and test**

Run: `cd experiments/day3-timing/web && npm run typecheck && npm test`
Expected: clean, and 75 tests pass.

- [ ] **Step 4: Regenerate `code` with the speakable step**

Run:
```bash
cd experiments/day3-timing/web && npm run speakable -- ../inputs/code.txt
cd ../speech && uv run generate.py ../out/speakable/code.txt
```
Expected: `generate.py` ends with `163 words, …s audio → …/out/code.{wav,json}` (about 63s).

- [ ] **Step 5: Verify the mapping end to end on real data**

Write a throwaway script **outside the repo**, e.g. in `$TMPDIR/check-speakable.ts`. Replace `<WEB>` with the absolute path of `experiments/day3-timing/web` and `<OUT>` with the absolute path of `experiments/day3-timing/out`:

```ts
import { readFileSync } from "node:fs";
import { mapWords } from "<WEB>/src/align";
import { toSourceWords } from "<WEB>/src/speakable/map";
const st = JSON.parse(readFileSync("<OUT>/code.speakable.json", "utf8"));
const r = JSON.parse(readFileSync("<OUT>/code.json", "utf8"));
const placed = toSourceWords(st, mapWords(st.speakable, r.words));
const unmapped = placed.words.filter((w) => w.charStart < 0).length;
console.log({ sameText: r.text === st.speakable, words: placed.words.length, unmapped, noSource: placed.noSource.length });
```

Run it with: `cd experiments/day3-timing/web && npx tsx $TMPDIR/check-speakable.ts`
Expected: `{ sameText: true, words: 163, unmapped: 0, noSource: 0 }`. Delete the script afterwards.

- [ ] **Step 6: Smoke-test the dev server**

If nothing is listening on port 5173, start `npx vite --port 5173 --strictPort` in the background from `experiments/day3-timing/web`. If something already is (the user may have it open), leave it running and use it.

Check:
- `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/code.speakable.json` → `200`
- `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:5173/src/main.ts` → `200`
- `curl -s http://localhost:5173/ | grep -c 'show-spoken'` → `1`

Stop the server only if you started it.

- [ ] **Step 7: Commit**

```bash
git add experiments/day3-timing/web/src/main.ts experiments/day3-timing/web/index.html
git commit -m "feat(day3): highlight source text through the speakable map"
```

---

### Task 8: Listening check and findings (needs the user)

**Files:**
- Modify: `experiments/day3-timing/FINDINGS.md`

- [ ] **Step 1: The user listens**

Open `http://localhost:5173/`, choose `code`, and tick "Show what's spoken". At 1×, check:
- `users.json` sounds like "users dot json".
- The URL is read piece by piece with "dot" and "slash", and the highlight walks through it.
- `=>` is "arrow" and `>=` is "greater than or equal to".
- `npm` is "N P M", and `src/utils/fetch-user.ts` is "source slash utils slash fetch user dot T S".
- The highlight stays in sync throughout.

Also confirm that `hello`, `messy` and `long` behave exactly as before.

- [ ] **Step 2: Add a "Speakable text" section to `FINDINGS.md`**

Insert this section before `## 8. Changes to TECHNICAL_DECISION.md`, filled in with what the user reported. Keep the heading names exactly as shown:

```markdown
## 7a. Speakable text (technical words)

Pipeline: `npm run speakable -- ../inputs/code.txt`, then `uv run generate.py ../out/speakable/code.txt`.

- Words: 163 Kokoro words; unmapped: <n>; no-source: <n>
- Sounds right (user, Chrome): <list what sounded right>
- Still wrong: <list remaining mispronunciations, or "none">
- Highlight walks through URL/path piece by piece: <yes/no + notes>
- hello/messy/long unchanged: <yes/no>
```

- [ ] **Step 3: Commit**

```bash
git add experiments/day3-timing/FINDINGS.md
git commit -m "docs(day3): record speakable text findings"
```
