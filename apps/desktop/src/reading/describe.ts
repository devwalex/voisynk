// What the log may say about a text that's read, instead of the text: its length, its writing systems and the kinds of
// characters in it. A report keeps this line, so the person's text never needs to be in one. The engine says the same
// in describe.py: both are checked against one list of examples (adapters/speech/kokoro/tests/describe_examples.json).

/** The writing systems a description names, in the order that breaks a tie; letters of any other are "other". */
const SCRIPTS = ["Latin", "Cyrillic", "Greek", "Arabic", "Hebrew", "Devanagari", "Chinese/Japanese", "Korean", "Thai"];
const ORDER = [...SCRIPTS, "other"];
/** Each one's letters, as ranges of code points: the same table as describe.py (Python has no script property), so 々,
 * ー and ＡＢＣ are counted alike in both. */
const RANGES: [string, number, number][] = [
  ["Latin", 0x41, 0x5a], ["Latin", 0x61, 0x7a], ["Latin", 0xaa, 0xaa], ["Latin", 0xba, 0xba],
  ["Latin", 0xc0, 0x24f], ["Latin", 0x250, 0x2af], ["Latin", 0x1e00, 0x1eff], ["Latin", 0x2c60, 0x2c7f],
  ["Latin", 0xa720, 0xa7ff], ["Latin", 0xab30, 0xab6f], ["Latin", 0xfb00, 0xfb06],
  ["Latin", 0xff21, 0xff3a], ["Latin", 0xff41, 0xff5a],
  ["Cyrillic", 0x400, 0x52f], ["Cyrillic", 0x1c80, 0x1c8f], ["Cyrillic", 0x2de0, 0x2dff], ["Cyrillic", 0xa640, 0xa69f],
  ["Greek", 0x370, 0x3ff], ["Greek", 0x1f00, 0x1fff],
  ["Arabic", 0x600, 0x6ff], ["Arabic", 0x750, 0x77f], ["Arabic", 0x8a0, 0x8ff], ["Arabic", 0xfb50, 0xfdff],
  ["Arabic", 0xfe70, 0xfeff],
  ["Hebrew", 0x590, 0x5ff], ["Hebrew", 0xfb1d, 0xfb4f],
  ["Devanagari", 0x900, 0x97f], ["Devanagari", 0xa8e0, 0xa8ff],
  ["Chinese/Japanese", 0x3005, 0x3007], ["Chinese/Japanese", 0x3021, 0x3029], ["Chinese/Japanese", 0x3031, 0x3035],
  ["Chinese/Japanese", 0x303b, 0x303c], ["Chinese/Japanese", 0x3040, 0x30ff], ["Chinese/Japanese", 0x31f0, 0x31ff],
  ["Chinese/Japanese", 0x3400, 0x4dbf], ["Chinese/Japanese", 0x4e00, 0x9fff], ["Chinese/Japanese", 0xf900, 0xfaff],
  ["Chinese/Japanese", 0xff66, 0xff9f], ["Chinese/Japanese", 0x20000, 0x3134f],
  ["Korean", 0x1100, 0x11ff], ["Korean", 0x3130, 0x318f], ["Korean", 0xa960, 0xa97f], ["Korean", 0xac00, 0xd7ff],
  ["Korean", 0xffa0, 0xffdc],
  ["Thai", 0xe00, 0xe7f],
];
/** Accents are counted on these: other scripts' vowel signs are marks too, and Russian's й and ё are letters of their own. */
const ACCENTED = new Set(["Latin", "Greek"]);
const LETTER = /\p{L}/u;
const MARK = /\p{Mn}/u;
/** A space between words: written out, the same set as describe.py's SPACES. */
const SPACES = "\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff";
const SPACE = new RegExp(`[${SPACES}]+`, "u");
const LINE_BREAK = /[\n\r\u2028\u2029]/;
/** Both with SPACES, not \\s (Python's and JavaScript's differ), and case folded on ASCII only (no u flag), as describe.py. */
const WEB_ADDRESS = new RegExp(`(?:https?://|www\\.)[^${SPACES}]`, "i");
/** Without + at either end: one that scans each run without spaces from every start takes seconds on Japanese text. */
const EMAIL_ADDRESS = new RegExp(`[^${SPACES}@]@[^${SPACES}@]+\\.[^${SPACES}@]`);

function script(letter: string): string {
  const code = letter.codePointAt(0)!;
  return RANGES.find(([, first, last]) => first <= code && code <= last)?.[0] ?? "other";
}

/** Emoji, by block (the same blocks as describe.py): Miscellaneous Symbols and Dingbats, and U+1F000 to U+1FAFF. */
function emoji(ch: string): boolean {
  const code = ch.codePointAt(0)!;
  return (code >= 0x2600 && code <= 0x27bf) || (code >= 0x1f000 && code <= 0x1faff);
}

/** Whether a Latin or Greek letter of `text` carries an accent (a combining mark, once decomposed). */
function accented(text: string): boolean {
  let base: string | null = null;
  for (const ch of text.normalize("NFD")) {
    if (MARK.test(ch)) {
      if (base !== null && LETTER.test(base) && ACCENTED.has(script(base))) return true;
    } else {
      base = ch;
    }
  }
  return false;
}

function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** "about: 96 characters · Latin, Cyrillic · numbers, a web address, emoji · longest word 31 letters". Characters are
 * counted as the engine counts them (an emoji is one), so both say the same. Approximate by design, by the rules
 * describe.py's docstring sets out. */
export function describe(text: string): string {
  const chars = [...text];
  const parts = [count(chars.length, "character", "characters")];
  const letters = new Map<string, number>();
  for (const ch of chars) {
    if (!LETTER.test(ch)) continue;
    const name = script(ch);
    letters.set(name, (letters.get(name) ?? 0) + 1);
  }
  const scripts = [...letters.keys()].sort((a, b) => letters.get(b)! - letters.get(a)! || ORDER.indexOf(a) - ORDER.indexOf(b));
  if (scripts.length) parts.push(scripts.join(", "));
  const found: [string, boolean][] = [
    ["numbers", chars.some((ch) => /\p{Nd}/u.test(ch))],
    ["a web address", WEB_ADDRESS.test(text)],
    ["an email address", EMAIL_ADDRESS.test(text)],
    ["emoji", chars.some(emoji)],
    ["symbols", chars.some((ch) => /\p{S}/u.test(ch) && !emoji(ch))],
    ["accented letters", accented(text)],
    ["line breaks", LINE_BREAK.test(text)],
  ];
  const contains = found.filter(([, present]) => present).map(([name]) => name);
  if (contains.length) parts.push(contains.join(", "));
  // A reduce, not Math.max(...): a long text has more words than a call takes arguments.
  const longest = text.split(SPACE).reduce((most, word) => Math.max(most, [...word].filter((ch) => LETTER.test(ch)).length), 0);
  if (longest) parts.push(`longest word ${count(longest, "letter", "letters")}`);
  return `about: ${parts.join(" · ")}`;
}
