import {
  FILE_EXTENSIONS,
  KEY_SYMBOL_NAMES,
  OPERATOR_NAMES,
  PRONUNCIATIONS,
  speakPart,
  speakTechnical,
  splitName,
  lookup,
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

/** Words in PRONUNCIATIONS that are also ordinary prose words ("id" isn't: Kokoro says it like "hid"). */
const PROSE_WORDS = new Set(["shift", "alt"]);

/** Directory names that make an unanchored, extension-less path look technical. */
const COMMON_DIRS = new Set([
  "src", "lib", "app", "apps", "bin", "dist", "build", "out", "node_modules", "docs", "test", "tests",
  "scripts", "packages", "components", "api", "utils", "public", "assets", "config", "server", "client",
  "pages", "routes", "internal", "cmd", "pkg", "vendor", "include", "etc", "usr", "var", "tmp", "home",
]);

/** "D.C", "e.g", "Ph.D", "M.Sc": 1–2 letter parts, all single letters or starting with a capital. */
function isAbbreviation(match: string): boolean {
  const parts = match.split(".");
  if (!parts.every((part) => /^[A-Za-z]{1,2}$/.test(part))) return false;
  return parts.every((part) => part.length === 1) || /^[A-Z]/.test(parts[0]);
}

/** A path segment that only code would contain: digits, _ - ., camelCase, or a common directory. */
function looksTechnical(segment: string): boolean {
  return /[\d_.-]/.test(segment) || /[a-z][A-Z]/.test(segment) || COMMON_DIRS.has(segment.toLowerCase());
}

const url: Detector = {
  name: "url",
  // Last char may not be trailing punctuation or a closing quote/bracket, so "see https://x.com."
  // keeps its full stop and "<https://x.com>" keeps its ">".
  pattern: /https?:\/\/\S*[^\s.,;:!?)\]"'`>*_}]/y,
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

const ip: Detector = {
  name: "ip",
  pattern: /\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?![\w.-]?\w)/y,
  split(match, start) {
    const [address] = match.split(":");
    if (address.split(".").some((n) => Number(n) > 255)) return [];
    const pieces: Piece[] = [];
    for (const m of match.matchAll(/\d+|[.:]/g)) {
      const at = start + m.index;
      const spoken = m[0] === "." ? "dot" : m[0] === ":" ? "colon" : m[0];
      pieces.push({ sourceStart: at, sourceEnd: at + m[0].length, spoken });
    }
    return pieces;
  },
};

/** One path segment; may start with "." (dotfiles like ".github"). */
const SEGMENT = String.raw`\.?[\w-]+(?:\.[\w-]+)*`;

const path: Detector = {
  name: "path",
  // Anchored ("/usr", "./a", "~/.bashrc") with 1+ segments, or unanchored with 2+ segments.
  pattern: new RegExp(
    String.raw`(?:(?:\.{1,2}\/|~\/|\/)${SEGMENT}(?:\/${SEGMENT})*|${SEGMENT}(?:\/${SEGMENT})+)(?![\w/])`,
    "y",
  ),
  split(match, start) {
    const segments = match.replace(/^(?:\.{1,2}|~)?\//, "").split("/");
    const anchored = /^(?:\.{1,2}\/|~\/|\/)/.test(match);
    const last = segments[segments.length - 1];
    const ext = last.includes(".") ? last.slice(last.lastIndexOf(".") + 1).toLowerCase() : "";
    if (segments.every((s) => /^\d+$/.test(s))) return []; // dates like 10/08/2026
    if (!anchored && !FILE_EXTENSIONS.has(ext)) {
      if (segments.length < 3) return []; // and/or, km/h
      if (!segments.some(looksTechnical)) return []; // he/she/they, Mon/Wed/Fri
    }
    return speakTechnical(match, start);
  },
};

const dotfile: Detector = {
  name: "dotfile",
  // Only after a space, bracket, quote or path start, so "wait...then" stays prose.
  pattern: /(?<=^|[\s(\["'`])\.[A-Za-z][\w-]*(?:\.[\w-]+)*(?![\w])/y,
  split: speakTechnical,
};

const fileName: Detector = {
  name: "fileName",
  pattern: /[\w-]+(?:\.[\w-]+)*\.[A-Za-z0-9]+(?![\w])/y,
  split(match, start) {
    if (isAbbreviation(match)) return []; // D.C., A.C.
    const ext = match.slice(match.lastIndexOf(".") + 1).toLowerCase();
    return FILE_EXTENSIONS.has(ext) ? speakTechnical(match, start) : [];
  },
};

const version: Detector = {
  name: "version",
  pattern: /v?\d+(?:\.\d+)+(?:-[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)?(?![\w.]?\w)/y,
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
    if (dash !== -1) pieces.push(...speakTechnical(match.slice(dash + 1), start + dash + 1));
    return pieces;
  },
};

const dottedName: Detector = {
  name: "dottedName",
  pattern: /[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?![\w])/y,
  split(match, start) {
    if (isAbbreviation(match)) return []; // e.g., a.m., U.S., Ph.D.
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

const keySymbol: Detector = {
  name: "keySymbol",
  // Each its own piece, so "⇧⌘P" is "Shift Command P": the builder puts a space between pieces and before a glued key.
  pattern: new RegExp(`[${Object.keys(KEY_SYMBOL_NAMES).join("")}]+`, "y"),
  split: (match, start) =>
    [...match].map((symbol, i) => ({ sourceStart: start + i, sourceEnd: start + i + 1, spoken: KEY_SYMBOL_NAMES[symbol] })),
};

const not: Detector = {
  name: "not",
  // A unary "!" glued to an operand ("!isLooping", "!(a && b)"). Kokoro drops "!" silently.
  // "!=" is an operator, and "Hi!" isn't at a word start, so prose exclamations stay as written.
  pattern: /!(?=[A-Za-z_$(])/y,
  split: (_match, start) => [{ sourceStart: start, sourceEnd: start + 1, spoken: "not" }],
};

/** Surnames with an inner capital ("McDonald", "DiCaprio") are prose, not camelCase. */
const PROSE_NAME = /^(?:Mc|Di|De|Le|La|Van|Von)[A-Z][a-z]+$/;
/** Short capitalised words ("PhD", "NaN") and brand names ("iPad", "eBay", "iOS") are prose. */
const PROSE_SHORT = /^[A-Z][A-Za-z]{0,3}$|^[a-z][A-Z]/;

const identifier: Detector = {
  name: "identifier",
  pattern: /[A-Za-z_][A-Za-z0-9_]*(?![\w])/y,
  split(match, start) {
    if (!match.includes("_") && (PROSE_SHORT.test(match) || PROSE_NAME.test(match))) return []; // PhD, iPad, McDonald
    const isCode = match.includes("_") || /[a-z][A-Z]/.test(match) || /[A-Z]{2,}[a-z]{2,}/.test(match);
    return isCode ? splitName(match, start) : [];
  },
};

const operator: Detector = {
  name: "operator",
  // Between operands on the same line, so list ("* item") and quote ("> text") markers stay prose.
  pattern: new RegExp(
    `(?<=[\\w)\\]}"'\`][ \\t]+)(?:${OPERATORS.map(escape).join("|")})(?=[ \\t]+(?:[\\w(\\[{"'\`$!-]|\\.\\d))`,
    "y",
  ),
  split(match, start) {
    const spoken = lookup(OPERATOR_NAMES, match);
    return spoken ? [{ sourceStart: start, sourceEnd: start + match.length, spoken }] : [];
  },
};

const pronounced: Detector = {
  name: "pronounced",
  pattern: /[A-Za-z]+(?![\w])/y,
  split(match, start) {
    const lower = match.toLowerCase();
    const spoken = lookup(PRONUNCIATIONS, lower);
    if (!spoken || PROSE_WORDS.has(lower)) return [];
    return [{ sourceStart: start, sourceEnd: start + match.length, spoken }];
  },
};

/** In priority order: the first detector that returns pieces wins. */
export const DETECTORS: readonly Detector[] = [
  url,
  email,
  ip,
  path,
  dotfile,
  fileName,
  version,
  dottedName,
  flag,
  keyCombo,
  keySymbol,
  not,
  identifier,
  operator,
  pronounced,
];
