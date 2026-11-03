import type { Piece } from "./types";

/**
 * `table[key]`, counting only the table's own entries: a plain object also inherits "constructor", "toString"
 * and the like, which must never be spoken ("the constructor" once came out as "function Object() { … }").
 */
export function lookup(table: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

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
/** Mac key symbols, which Kokoro says nothing for, by name. */
export const KEY_SYMBOL_NAMES: Readonly<Record<string, string>> = {
  "⌘": "Command",
  "⌥": "Option",
  "⇧": "Shift",
  "⌃": "Control",
  "↩": "Return",
  "⌫": "Delete",
  "⇥": "Tab",
  "⎋": "Escape",
};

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
  yml: "yaml",
  cpp: "C plus plus",
  pkg: "package",
  json: "json",
};

/** Acronyms that stay spelled out even inside SCREAMING_SNAKE_CASE names, keyed by lowercase. */
const ACRONYMS: ReadonlySet<string> = new Set([
  "api", "url", "uri", "http", "https", "html", "css", "xml", "sql", "ui", "ux", "cpu", "gpu",
  "os", "db", "aws", "sdk", "cli", "jwt", "uuid", "tls", "ssl", "dns", "ip", "tcp", "udp",
  "ai", "ci", "cd", "utf", "sso", "eof", "orm", "iam", "seo", "otp", "pii", "oidc",
]);

export const FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  "json", "ts", "tsx", "js", "jsx", "mjs", "cjs", "md", "py", "txt", "yaml", "yml", "toml",
  "html", "css", "sh", "rs", "go", "java", "c", "h", "cpp", "wav", "png", "jpg", "svg", "pdf", "lock",
]);

const spell = (letters: string) => letters.toUpperCase().split("").join(" ");

/**
 * How one name part is spoken: lexicon, else 2–4 capitals spelled out, else 2–4 lowercase
 * letters with no vowel spelled out ("tsx"), else unchanged.
 */
export function speakPart(part: string): string {
  const known = lookup(PRONUNCIATIONS, part.toLowerCase());
  if (known) return known;
  if (/^[A-Z]{2,4}$/.test(part)) return spell(part);
  if (/^[a-z]{2,4}$/.test(part) && !/[aeiouy]/.test(part)) return spell(part);
  return part;
}

/** A part of a SCREAMING_SNAKE_CASE name: a word ("NODE" → "node") unless it is an acronym. */
function speakConstantPart(part: string): string {
  const lower = part.toLowerCase();
  const known = lookup(PRONUNCIATIONS, lower);
  if (known) return known;
  if (/^\d+$/.test(part)) return part;
  if (ACRONYMS.has(lower) || !/[AEIOUY]/.test(part)) return spell(part);
  return lower;
}

/** Name parts: camelCase words, acronyms, lowercase runs, digit runs. "_" and "-" are skipped. */
const NAME_PART = /[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g;

/**
 * Split a name like "getUserById", "HTTPServer", "user_id" or "fetch-user" into pieces.
 * `start` is the name's absolute offset in the source. Separators ("_", "-") are silent.
 */
export function splitName(text: string, start: number): Piece[] {
  const isConstant = text.includes("_") && !/[a-z]/.test(text);
  const pieces: Piece[] = [];
  for (const match of text.matchAll(NAME_PART)) {
    const part = match[0];
    const spoken = isConstant ? speakConstantPart(part) : speakPart(part);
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
    } else {
      const symbol = lookup(SYMBOL_NAMES, token);
      if (symbol) pieces.push({ sourceStart: at, sourceEnd: at + 1, spoken: symbol });
    }
  }
  return pieces;
}
