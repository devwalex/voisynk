# Speakable Text: Technical Words with Source Mapping

> Status: Approved design
> Date: 2026-10-08
> Sub-project 1 of 5 of the speakable-text work. Follows [Day 3 FINDINGS §5](../../../experiments/day3-timing/FINDINGS.md).

## Problem

Kokoro reads technical text as if it were prose:
- `users.json` gets a full-stop pause instead of "dot".
- The dots in URLs aren't spoken.
- `=>` is spoken only as "equals".
- A URL is one 8-second word, so its highlight freezes.

Technical text must be rewritten into **speakable text** before it reaches the speech engine. Highlighting must still land on the **original** text, so every spoken piece needs to know which source characters it came from.

## Scope

**In scope:**
- the mapping mechanism (segments)
- rules for technical words: URLs, emails, paths, file names, versions, dotted names, flags, key combinations, identifiers and operators
- one speaking style: a developer reading aloud to another developer
- piece-by-piece highlighting
- integration into the Day 3 experiment page

**Out of scope, as later sub-projects:**
2. Code blocks as a unit (read, summarize or skip)
3. Markdown and document structure
4. Verbosity levels (minimal / normal / literal)
5. Math, units, non-English text

Also out of scope:
- **Prose normalization** (`$5`, `3.14`, `10:30`, `Dr.`): Kokoro already handles it well.
- **Moving code into `core/`:** this stays in the experiment until it settles.

## Decisions

| Decision | Choice |
| --- | --- |
| Speaking style | Developer reading aloud: punctuation that carries meaning is spoken (`.` "dot", `/` "slash"); noise (`https://`, `_`, brackets) is silent |
| Highlight granularity | Each piece in turn: `src` → `/` → `utils` → … Silent characters are never highlighted. |
| Approach | Detect technical words, split them into pieces; each piece maps one source range to one spoken string, so the mapping is exact by construction |
| Location | `experiments/day3-timing/web/src/speakable/` (moves to `core/text/` later) |

## Data Model

```ts
// src/speakable/types.ts
export interface Segment {
  kind: "verbatim" | "piece";
  sourceStart: number;  // range in SpeakableText.source; end exclusive
  sourceEnd: number;
  spokenStart: number;  // range in SpeakableText.speakable; end exclusive
  spokenEnd: number;
}

export interface SpeakableText {
  source: string;       // original text, what the user sees
  speakable: string;    // what the speech engine is given
  segments: Segment[];
}

/** One spoken unit produced by a detector. */
export interface Piece {
  sourceStart: number;  // absolute offset in source
  sourceEnd: number;
  spoken: string;       // non-empty
}
```

**Segment kinds:**
- **verbatim:** prose copied character for character (`source.slice(sourceStart, sourceEnd) === speakable.slice(spokenStart, spokenEnd)`). A position inside it translates one-to-one.
- **piece:** a technical piece with its own spoken text. Any spoken position inside it maps to the piece's whole source range.

**Silent characters** belong to no segment, so they are never spoken or highlighted. These are characters *inside a matched technical word* that aren't spoken: URL schemes, `www.`, inner `_` and `-` in names, and `+` in key combinations.

Characters *outside* matches, such as backticks, brackets and `;`, stay in verbatim prose. Kokoro already ignores them, so they aren't spoken either, and they are never highlighted because no Kokoro word maps to them.

**Example:** `see users.json now`

```text
speakable:  "see users dot json now"
segments:   verbatim "see " → "see "
            piece    "users" → "users"
            piece    "."     → "dot"
            piece    "json"  → "json"
            verbatim " now"  → " now"
```

**Invariants** (checked in tests and by `prepare.ts`):
1. Segments are ordered, and their `sourceStart` and `spokenStart` increase strictly, so ranges never overlap in either string.
2. Every non-space character of `speakable` lies inside exactly one segment. The only text outside segments is the single spaces inserted between pieces; two uncovered spaces in a row are a violation.
3. Every verbatim segment's source and spoken slices are identical.
4. Every piece segment has non-empty spoken text.
5. No source whitespace lies outside every segment. Only silent characters inside technical words may be skipped, so dropped prose is caught.

## Units

### `src/speakable/lexicon.ts`

- `SYMBOL_NAMES`: `.` "dot", `/` "slash", `@` "at", `-` "dash", `?` "question mark", `=` "equals", `&` "and", `#` "hash", `+` "plus".
- `OPERATOR_NAMES`:
  - `=>` "arrow", `->` "arrow"
  - `>=` "greater than or equal to", `<=` "less than or equal to"
  - `===` "strictly equals", `!==` "strictly not equal to"
  - `==` "equals", `!=` "not equal to", `=` "equals"
  - `&&` "and", `||` "or"
  - `+` "plus", `*` "times", `%` "mod"
  - `<` "less than", `>` "greater than"
  - A spaced `-` or `/` is deliberately **not** an operator, because prose uses ` - ` as a dash and ` / ` as "or".
- `PRONUNCIATIONS`, a case-insensitive lookup for whole name parts:
  - `src` "source", `npm` "N P M", `io` "I O", `id` "I D"
  - `ts` "T S", `js` "J S", `md` "M D"
  - `readme` "read me"
  - `ctrl` "control", `cmd` "command", `alt` "alt", `shift` "shift"
- `FILE_EXTENSIONS`: json, ts, tsx, js, jsx, mjs, cjs, md, py, txt, yaml, yml, toml, html, css, sh, rs, go, java, c, h, cpp, wav, png, jpg, svg, pdf, lock.
- `speakPart(part)`: how one name part is spoken. After the lexicon and the 2–4 capitals rule, 2–4 lowercase letters with no vowel (`tsx`, `pdf`, `rc`) are also spelled out ("T S X"). The lexicon also maps `yml` → "yaml", `cpp` → "C plus plus" and `pkg` → "package", and keeps `json` as "json".
  1. If it's in `PRONUNCIATIONS`, use that.
  2. Otherwise, if it is 2–4 capital letters (`HTTP`), spell it out ("H T T P").
  3. Otherwise, return the part unchanged.

### `src/speakable/detectors.ts`

```ts
export interface Detector {
  name: string;
  /** Sticky regex (flag "y"), tried at a given position. */
  pattern: RegExp;
  /** Turn the match at absolute offset `start` into pieces. Returning [] rejects the match. */
  split(match: string, start: number): Piece[];
}
export const DETECTORS: Detector[]; // in priority order
```

**Shared helper, `splitName(text, start)`:**
- Splits a name into parts at camelCase boundaries (`getUserById` → get, User, By, Id), at acronym boundaries (`HTTPServer` → HTTP, Server), at `_` and at inner `-`.
- `_` and inner `-` are silent separators.
- Each part becomes a piece spoken via `speakPart`, lowercased unless it is spelled out.
- **SCREAMING_SNAKE_CASE** (contains `_`, no lowercase letters): each part is read as a lowercase word (`NODE_ENV` → "node env"). It is spelled out only if it is in an `ACRONYMS` list (API, URL, HTTP, AI, CI, UTF, …) or has no vowel (`API_KEY` → "A P I key").

**Detectors, in priority order.** A detector matches only at a word start, meaning the preceding character is not a letter, digit or `_`.

| # | Name | Matches | Split |
| --- | --- | --- | --- |
| 1 | url | `https?://` + non-space chars | See below. |
| 2 | email | `name@domain.tld` | Local part via `splitName`; `@` "at"; domain parts joined by `.` "dot". |
| 3 | ip | Four numbers 0–255 joined by `.`, optional `:port`, not followed by a `-tag` (so `1.2.3.4-beta` stays a version) | `.` "dot"; `:` "colon"; numbers as written. Comes before `version`, so `192.168.1.1` isn't read with "point". |
| 4 | path | Anchored (`./`, `../`, `/`, `~/`) with 1+ segments, or unanchored with 2+ segments. A segment may start with `.` (`.github`). An unanchored path without a known extension needs 3+ segments **and** at least one technical-looking segment (a digit, `_`, `-` or `.`, camelCase, or a common directory name such as `src`, `lib` or `components`). So `and/or`, `km/h`, `he/she/they` and `Mon/Wed/Fri` stay prose. | Each `/` "slash"; each segment via `splitName`; a leading `.` "dot"; `~` silent. |
| 5 | dotfile | `.name` (`.env`, `.gitignore`, `.env.local`), only after a start, whitespace, bracket or quote, so `wait...then` stays prose | `.` "dot"; name via `splitName`. |
| 6 | fileName | `name.ext` where `ext` is in `FILE_EXTENSIONS` (case-insensitive), not an abbreviation (see below) | Name via `splitName`; `.` "dot"; extension via `speakPart`. |
| 7 | version | `v` + digits(.digits)+, or digits(.digits){2,}, optional `-tag` (the tag may contain dots: `-rc.1`) | `v` "version"; numbers verbatim as pieces; `.` "point"; in the tag, `.` is "dot". |
| 8 | dottedName | identifier(.identifier)+, not an abbreviation | Parts via `splitName`; `.` "dot". |
| 9 | flag | `-`/`--` + letter, then letters/digits/`-` | Each leading `-` "dash"; rest via `splitName`. |
| 10 | keyCombo | modifier(+key)+, where the first part is ctrl/cmd/alt/shift/option/meta (case-insensitive) | Each part via `speakPart`; `+` silent. |
| 11 | not | A unary `!` glued to an operand (`!isLooping`, `!(a && b)`). Not `!=`, and not a prose `!` (`Hi!`, `Great!`), which isn't at a word start. Kokoro drops `!` silently, so without this the meaning flips. | One piece: "not". |
| 12 | identifier | A name containing `_`, or a lowercase letter followed by an uppercase one, or an acronym before a word (`HTTPServer`). Without `_`, short capitalised words (up to 4 characters: `PhD`, `NaN`), brand-style names starting with one lowercase letter (`iPad`, `eBay`, `iOS`) and surnames (`McDonald`, `DiCaprio`) stay prose. Short code like `getX` and `byId`, and `OAuth`, are still split. | `splitName`. |
| 13 | operator | A token from `OPERATOR_NAMES` between operands on the same line: preceded by a letter, digit, `_`, closing bracket, quote or backtick, then spaces or tabs; and followed by spaces or tabs, then a letter, digit, `_`, opening bracket, quote, backtick, `$`, `!`, `-` or `.digit`. So `` `a` === `b` `` and `x = .5` are read as operators. So list (`* item`), quote (`> text`) and divider (`* * *`) markers stay prose. | One piece. |
| 14 | pronounced | A whole letters-only word whose lowercase form is in `PRONUNCIATIONS`, except `id`, `shift` and `alt` (ordinary prose words) | One piece via `speakPart`, e.g. a bare `npm` → "N P M", `src` → "source". |

**Abbreviation rule** (for `fileName` and `dottedName`): if every dot-separated part is 1–2 letters, and either all parts are single letters or the first starts with a capital, the match is prose. That keeps `e.g.`, `D.C.`, `A.C.`, `U.S.`, `Ph.D.` and `M.Sc.` as written.

**url split:**
- `http://`, `https://` and a leading `www.` are silent.
- Trailing `.`, `,`, `;`, `:`, `!`, `?`, `)`, `]`, `}`, quotes, backticks, `>`, `*` and `_` are excluded from the match, so `"https://x.com"` and `<https://x.com>` keep their closing characters.
- The host parts are joined by `.` "dot".
- Path segments are joined by `/` "slash", and each goes through the file-name rule or `splitName`.
- `?` "question mark", `=` "equals", `&` "and", `#` "hash".

**Must stay prose:**
- `e.g.`, `a.m.`, `U.S.`, `Dr. Smith`
- `in 2026.`, `3.14`, `1.5`, `95%`
- `well-known`, `>Reload`, `x-ray`
- `and/or`, `km/h`, `he/she/they`, `Mon/Wed/Fri`, `10/08/2026`
- `Washington, D.C.`, `a Ph.D. in`, `McDonald's`, `a PhD`, `NaN`
- `Items:` followed by `* first` lines, `> quoted` lines, `wait...then`
- `Voisynk - a reading tool` (spaced hyphen)
- ordinary words, including `ID`, `Shift` and `Alt` on their own

**Sentence end:** `see users.json.` → only `users.json` is matched, and the final `.` stays prose.

### `src/speakable/build.ts`: `toSpeakable(source: string): SpeakableText`

- Scans from left to right. At each word-start position it tries `DETECTORS` in order, and the first match that returns at least one piece wins.
- Text between matches becomes one verbatim segment, copied unchanged. Empty runs are skipped.
- A match's pieces are appended in order, separated by single spaces.
  - A single space is also inserted between a piece and adjacent verbatim text when there's no whitespace at the boundary. For example, `applyDiscount(total` gives "apply discount (total".
  - Precisely: between two pieces there is always a space. A piece followed by verbatim text gets a space only if that text starts with a letter, digit or opening bracket `( [ {`. Verbatim text followed by a piece gets a space only if it ends with a letter, digit or closing bracket `) ] }`. All other punctuation stays attached: `see users.json.` → "see users dot json.", `` `npm `` → "`N P M", `Map<string, UserId>` → "Map<string, user I D>". This matters because a *spaced* `<` or `>` would be read aloud as "less than" or "greater than".
  - These added spaces belong to no segment.
- Never throws. Text no detector matches is verbatim.
- Plain prose with no technical words gives `speakable === source` and one verbatim segment.

### `src/speakable/map.ts`: `toSourceRange(st, spokenStart, spokenEnd): [number, number] | null`

- Collects every segment that overlaps `[spokenStart, spokenEnd)`.
  - For a verbatim segment, it uses the exact translated sub-range.
  - For a piece segment, it uses the whole piece source range.
- Returns the union `[min start, max end]`, or `null` if no segment overlaps (e.g. the range covers only an inserted space).

`toSourceWords(st, words: MappedWord[]): { words: MappedWord[]; noSource: number[] }` applies `toSourceRange` to every word placed by `mapWords`. Words without a source become unmapped, and their indices are returned in `noSource`. The page uses this pure helper so the translation is unit-tested.

### `src/speakable/invariants.ts`: `findViolation(st): string | null`

Checks invariants 1–4 and describes the first violation. It is used by the tests and by `prepare.ts`.

### `scripts/prepare.ts`

- Usage: `npm run speakable -- <path-to-text-file>`. It runs under `tsx`, which is added as a dev dependency. The script is deliberately not named `prepare`, because npm runs a script called `prepare` automatically on every install.
- It reads the file and trims leading and trailing whitespace (`.trim()`), matching `generate.py`'s `.strip()`.
- It runs `toSpeakable` and checks invariants 1–4. On a violation it exits non-zero and prints the offending segment.
- It writes:
  - `out/<name>.speakable.json`, the `SpeakableText`
  - `out/speakable/<name>.txt`, the speakable text. Keeping the file name `<name>` means `generate.py` writes `<name>.wav` and `<name>.json` unchanged.
- It prints the speakable text and a count of segments by kind.

**Pipeline per sample:**

```bash
cd experiments/day3-timing/web && npm run speakable -- ../inputs/code.txt
cd ../speech && uv run generate.py ../out/speakable/code.txt
```

`generate.py` itself does not change.

### Page changes (`src/main.ts`, `index.html`)

- `load(name)` also fetches `/<name>.speakable.json`.
  - On a 404, the page builds an identity mapping: one verbatim segment over `SpeechResult.text`, with `source = speakable = SpeechResult.text`. Samples without the speakable step behave exactly as before.
  - The stale-load guard also covers this fetch.
- Mapping and highlighting:
  - It runs `mapWords(st.speakable, result.words)` (unchanged).
  - It then translates each mapped word with `toSourceRange`. A `null` result goes into the unmapped list with the reason "no source".
  - The page renders `st.source`.
- Shared spans: several words can translate to the same source range, e.g. "N", "P", "M" all → `npm`.
  - `render` gives each distinct source range one span.
  - Each word index points at its span, so several indices can share one span.
  - A word whose source range overlaps the previous span but isn't identical joins that span, so no text is ever duplicated.
- A checkbox **"Show what's spoken"** shows `st.speakable` in a monospace block under the text.
- `wordAt`, `mapWords` and the playback controls are unchanged.

## Error Handling

- `toSpeakable` never throws, and anything unrecognized is prose.
- `prepare.ts` fails loudly if the input is missing or an invariant is violated, so audio is never synthesized from a broken map.
- On the page, a missing `.speakable.json` falls back to identity, and an unmappable word is listed as unmapped. Neither blocks playback.

## Testing (Vitest)

- `detectors.test.ts`: per detector, positive cases with exact `Piece[]` (offsets and spoken text), plus every "must stay prose" case above.
- `lexicon.test.ts`: `speakPart` and `splitName` (`getUserById`, `HTTPServer`, `user_id`, `fetch-user`).
- `build.test.ts`:
  - golden tests for every line of `inputs/code.txt`, checking the exact `speakable` text
  - the `see users.json now` segment example
  - `see users.json.` keeps the final full stop as prose
  - invariants 1–4 on every input file
  - `toSpeakable(x).speakable === x` for `hello.txt`, `messy.txt` and `long.txt`
- `map.test.ts`:
  - a range inside a verbatim segment
  - a single piece
  - a range spanning a piece and verbatim text
  - a range covering only an inserted space returns `null`

**Expected speakable text for `code.txt` key items:**

| Source | Speakable |
| --- | --- |
| `` `npm install voisynk --save-dev` `` | `` `N P M install voisynk dash dash save dev` `` |
| `reader.play({ speed: 1.5 })` | `reader dot play ({ speed: 1.5 })` (brackets stay in verbatim prose; Kokoro already ignores them) |
| `getUserById` | `get user by I D` |
| `user_id` | `user I D` |
| `users.json` | `users dot json` |
| `src/utils/fetch-user.ts` | `source slash utils slash fetch user dot T S` |
| `items.reduce((sum, x) => sum + x.price, 0);` | `items dot reduce ((sum, x) arrow sum plus x dot price, 0);` |
| `total >= 100` | `total greater than or equal to 100` |
| `applyDiscount(total * 0.9)` | `apply discount (total times 0.9)` |
| URL | `github dot com slash voisynk slash core slash blob slash main slash read me dot M D` |
| `dev@voisynk.io` | `dev at voisynk dot I O` |
| `v2.3.1-beta` | `version 2 point 3 point 1 beta` |
| `Ctrl+Shift+P` | `control shift P` |
| `< 2s` | `less than 2s` |

`npm` is matched by the `pronounced` detector (#11), because it is a bare prose word.

## Success Criteria

1. All tests pass, and `toSpeakable` leaves `hello`, `messy` and `long` unchanged.
2. You confirm by ear that `code` sounds right: "users dot json", the URL read piece by piece with its dots, `=>` as "arrow", `>=` in full.
3. During the URL and the file path, the highlight moves piece by piece and stays in sync.
4. `FINDINGS.md` gets a "Speakable text" section with the results and any mispronunciations that remain.
